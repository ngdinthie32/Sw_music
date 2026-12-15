import net from 'node:net';
import tls from 'node:tls';

export interface SmtpConfig {
  host: string;
  port: number;
  user?: string;
  pass?: string;
  from: string;
}

export function readSmtpConfig(env = process.env): SmtpConfig | null {
  const host = env.SMTP_HOST?.trim() ?? '';
  if (!host) return null;
  const rawPort = Number.parseInt(env.SMTP_PORT ?? '587', 10);
  const port = Number.isFinite(rawPort) && rawPort >= 1 && rawPort <= 65535 ? rawPort : 587;
  const user = env.SMTP_USER?.trim() || undefined;
  const pass = env.SMTP_PASS ?? undefined;
  const from = (env.SMTP_FROM?.trim() || user || 'noreply@swmusic.local').replace(/[\r\n<>]+/g, '');
  return {host, port, user, pass, from};
}

function sanitizeHeaderValue(value: string): string {
  return value.replace(/[\r\n]+/g, ' ').trim();
}

export async function sendPasswordResetSmtpMail(params: {
  config: SmtpConfig;
  to: string;
  displayName: string;
  resetUrl: string;
  timeoutMs?: number;
}): Promise<void> {
  const {config, timeoutMs = 6000} = params;
  const cleanTo = sanitizeHeaderValue(params.to).replace(/[<>]/g, '');
  const cleanFrom = sanitizeHeaderValue(config.from);
  const cleanName = sanitizeHeaderValue(params.displayName) || 'bạn';
  const subjectText = 'Đặt lại mật khẩu tài khoản SW Music';
  const encodedSubject = `=?UTF-8?B?${Buffer.from(subjectText, 'utf8').toString('base64')}?=`;

  const bodyLines = [
    `Xin chào ${cleanName},`,
    '',
    'Chúng tôi nhận được yêu cầu đặt lại mật khẩu cho tài khoản SW Music của bạn.',
    'Liên kết dưới đây có hiệu lực trong 30 phút và chỉ sử dụng được một lần:',
    params.resetUrl,
    '',
    'Nếu bạn không yêu cầu đặt lại mật khẩu, hãy bỏ qua email này.',
  ];

  const message = [
    `From: <${cleanFrom}>`,
    `To: <${cleanTo}>`,
    `Subject: ${encodedSubject}`,
    `Date: ${new Date().toUTCString()}`,
    'MIME-Version: 1.0',
    'Content-Type: text/plain; charset=UTF-8',
    'Content-Transfer-Encoding: 8bit',
    '',
    ...bodyLines.map((line) => (line.startsWith('.') ? `.${line}` : line)),
    '.',
    '',
  ].join('\r\n');

  const implicitTls = config.port === 465;
  const normalizedHost = config.host.trim().toLowerCase().replace(/^\[|\]$/g, '');
  const isLoopbackHost = normalizedHost === 'localhost' || normalizedHost === '127.0.0.1';

  await new Promise<void>((resolve, reject) => {
    let socket: net.Socket | tls.TLSSocket = implicitTls
      ? tls.connect({host: config.host, port: config.port, servername: config.host})
      : net.createConnection({host: config.host, port: config.port});

    let settled = false;
    let tlsActive = implicitTls;
    let buffer = '';
    let currentReplyLines: string[] = [];
    const queuedReplies: Array<{code: number; text: string}> = [];
    let pendingWaiter: ((reply: {code: number; text: string}) => void) | null = null;

    const finish = (err?: Error) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      try {
        socket.destroy();
      } catch {
        // ignore socket cleanup errors
      }
      if (err) reject(err);
      else resolve();
    };

    const timer = setTimeout(() => finish(new Error('SMTP connection timed out')), timeoutMs);
    timer.unref?.();

    const attachDataListeners = (sock: net.Socket | tls.TLSSocket) => {
      sock.setEncoding('utf8');
      sock.on('error', (err) => finish(err instanceof Error ? err : new Error(String(err))));
      sock.on('close', () => {
        if (!settled) finish(new Error('SMTP connection closed unexpectedly'));
      });
      sock.on('data', (chunk: string) => {
        buffer += chunk;
        const lines = buffer.split('\r\n');
        buffer = lines.pop() ?? '';
        for (const line of lines) {
          const match = /^(\d{3})([ -])(.*)$/.exec(line);
          if (!match) continue;
          currentReplyLines.push(line);
          if (match[2] === ' ') {
            const reply = {code: Number(match[1]), text: currentReplyLines.join('\r\n')};
            currentReplyLines = [];
            if (pendingWaiter) {
              const waiter = pendingWaiter;
              pendingWaiter = null;
              waiter(reply);
            } else {
              queuedReplies.push(reply);
            }
          }
        }
      });
    };

    const waitReply = (): Promise<{code: number; text: string}> => {
      const queued = queuedReplies.shift();
      if (queued) return Promise.resolve(queued);
      return new Promise((res) => {
        pendingWaiter = res;
      });
    };

    const sendCommand = async (cmd: string, expectedPrefix: number): Promise<string> => {
      const replyPromise = waitReply();
      socket.write(`${cmd}\r\n`);
      const reply = await replyPromise;
      if (Math.floor(reply.code / 100) !== expectedPrefix) {
        throw new Error(`SMTP error ${reply.code}: ${reply.text}`);
      }
      return reply.text;
    };

    attachDataListeners(socket);

    void (async () => {
      try {
        const greeting = await waitReply();
        if (Math.floor(greeting.code / 100) !== 2) {
          throw new Error(`SMTP greeting failed: ${greeting.code}`);
        }
        const ehloText = await sendCommand('EHLO swmusic.local', 2);

        if (!implicitTls && /\bSTARTTLS\b/i.test(ehloText)) {
          await sendCommand('STARTTLS', 2);
          socket.removeAllListeners('data');
          socket.removeAllListeners('error');
          socket.removeAllListeners('close');
          const upgraded = tls.connect({socket, servername: config.host});
          socket = upgraded;
          buffer = '';
          currentReplyLines = [];
          queuedReplies.length = 0;
          attachDataListeners(upgraded);
          await new Promise<void>((res, rej) => {
            upgraded.once('secureConnect', () => res());
            upgraded.once('error', rej);
          });
          tlsActive = true;
          await sendCommand('EHLO swmusic.local', 2);
        }

        if (config.user && config.pass) {
          if (!tlsActive && !isLoopbackHost) {
            throw new Error('Refusing cleartext SMTP AUTH without STARTTLS on non-loopback host');
          }
          const authToken = Buffer.from(`\u0000${config.user}\u0000${config.pass}`, 'utf8').toString('base64');
          await sendCommand(`AUTH PLAIN ${authToken}`, 2);
        }

        await sendCommand(`MAIL FROM:<${cleanFrom}>`, 2);
        await sendCommand(`RCPT TO:<${cleanTo}>`, 2);
        await sendCommand('DATA', 3);

        const dataReplyPromise = waitReply();
        socket.write(message);
        const dataReply = await dataReplyPromise;
        if (Math.floor(dataReply.code / 100) !== 2) {
          throw new Error(`SMTP DATA rejected: ${dataReply.code}`);
        }

        try {
          await sendCommand('QUIT', 2);
        } catch {
          // Message already accepted
        }
        finish();
      } catch (err) {
        finish(err instanceof Error ? err : new Error(String(err)));
      }
    })();
  });
}
