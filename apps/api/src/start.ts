if (process.env.NODE_ENV !== 'production') throw new Error('API start requires NODE_ENV=production. Use npm run dev locally.');
await import('./server.js');
export {};
