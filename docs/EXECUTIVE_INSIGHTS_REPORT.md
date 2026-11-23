# Báo cáo phân tích SW Music

Báo cáo sinh từ [numbers.json](../reports/numbers.json) lúc `2026-11-18T04:37:50.350Z`. Mỗi mã số trỏ tới bộ lọc, cỡ mẫu, nguồn và mã truy vấn trong snapshot.

## Kết quả sản phẩm

**Chưa có dữ liệu beta đủ điều kiện công bố.** Báo cáo công khai giữ KPI sản phẩm ở trạng thái chờ duyệt nguồn gốc, đồng ý thu thập và cỡ mẫu. Mã `beta_product_metrics`, nguồn `real_beta`.

## Độ phủ đo lường của danh mục

Nguồn `catalog_metadata`. Có **4/259 bài** có khả năng ghi telemetry (**1,54%**). `catalog_coverage` · `discovery_playback_coverage_v1`.

Phạm vi gồm các kệ bài hát tại Khám phá của khách, kể cả kệ mở YouTube. Mẫu số đếm bài duy nhất theo nhà cung cấp và ID. Nhạc trên máy và thẻ album nằm ngoài mẫu. Chỉ số này đo khả năng ghi theo metadata. Đồng ý thu thập và điều kiện phiên người dùng được kiểm tra riêng.

## Mẫu đối chiếu ListenBrainz

Nguồn `public_dataset`. Chưa có mẫu đạt ngưỡng kiểm tra từ dump công khai chính thức. `public_listens` · `lb_inventory_v1` · `public_accounts` · `lb_inventory_v1`.

W1 quan sát dùng lần nghe đầu tiên xuất hiện sau cửa sổ rửa, với ngày rửa và cỡ mẫu tối thiểu lưu trong bộ lọc. Mỗi tỷ lệ đủ mẫu có khoảng tin cậy Wilson. Tài khoản ListenBrainz tự ghi nhận lịch sử và có thể đã hoạt động trước cửa sổ. Kết quả chỉ mô tả mẫu công khai.

Chưa có cohort công khai để báo cáo.

Chưa có phân khúc công khai để báo cáo.

## Kiểm chứng phương pháp

Nguồn `synthetic`. Bảng dùng dữ liệu mô phỏng với bộ lọc hiển thị trong snapshot. Tỷ lệ dưới đây kiểm tra cách tính W1 trên dữ liệu có sẵn.

| Tuần bắt đầu (UTC) | Đủ quan sát N | Quay lại W1 | Bị cắt cửa sổ | W1 | Mã số và truy vấn |
| --- | ---: | ---: | ---: | ---: | --- |
| 2026-08-31 | 500 | 199 | 0 | 39,8% | `synthetic_w1_2026-08-31` · `lb_w1_v1` |
| 2026-09-07 | 500 | 191 | 0 | 38,2% | `synthetic_w1_2026-09-07` · `lb_w1_v1` |
| 2026-09-14 | 500 | 210 | 0 | 42% | `synthetic_w1_2026-09-14` · `lb_w1_v1` |
| 2026-09-21 | 500 | 225 | 0 | 45% | `synthetic_w1_2026-09-21` · `lb_w1_v1` |

W1 gộp đạt **825/2000, 41,25%**. `synthetic_w1_all` · `lb_w1_v1`.

Kiểm tra TTFA của lượt mô phỏng cho P50 **1.384 ms**, P95 **2.393 ms** trên **N=7284** lượt bắt đầu có TTFA hợp lệ. `synthetic_ttfa_p50` · `playback_synthetic_ttfa_v1` · `synthetic_ttfa_p95` · `playback_synthetic_ttfa_v1`.

### Hiệu ứng cài sẵn và khôi phục

Nguồn `synthetic`. Dữ liệu được đưa qua reducer và đối chiếu manifest hoạt động. Khoảng tin cậy dùng sai số chuẩn gom cụm theo người dùng mô phỏng.

| Kiểm tra | Cài sẵn | Khôi phục | Khoảng tin cậy | Đơn vị | N lượt và cụm | Mã số |
| --- | ---: | ---: | --- | --- | --- | --- |
| completion_treatment_uplift | 8 | 7,196 | [4.914, 9.479] | percentage_points | 7284 lượt, 2000 cụm | `synthetic_effect_completion_treatment_uplift` · `synthetic_effect_validation_v1` |
| jamendo_ttfa_shift | 500 | 504,718 | [477.974, 531.462] | ms | 4838 lượt, 1950 cụm | `synthetic_effect_jamendo_ttfa_shift` · `synthetic_effect_validation_v1` |
| early_skip_probability_per_second_ttfa | 2.5 | 2,367 | [0.782, 3.951] | percentage_points_per_second | 7284 lượt, 2000 cụm | `synthetic_effect_early_skip_probability_per_second_ttfa` · `synthetic_effect_validation_v1` |
| negative_local_ttfa_shift | 0 | -3,752 | [-29.527, 22.022] | ms | 4820 lượt, 1950 cụm | `synthetic_effect_negative_local_ttfa_shift` · `synthetic_effect_validation_v1` |
| negative_random_tag_completion | 0 | 0,356 | [-1.959, 2.67] | percentage_points | 7284 lượt, 2000 cụm | `synthetic_effect_negative_random_tag_completion` · `synthetic_effect_validation_v1` |

### Kiểm chứng power và hiệu chỉnh khoảng tin cậy

Nguồn `synthetic`. Các lần mô phỏng Bernoulli độc lập kiểm tra phương pháp thống kê. Mỗi lần dùng đơn vị độc lập theo số tài khoản trong mỗi nhánh. Chi tiết thiết kế và giới hạn lưu trong [validation JSON](../reports/synthetic-validation.json).

| Kịch bản | N mỗi nhánh | Số lần | Tỷ lệ bác bỏ H0 | Mức phủ KTC | Mã số |
| --- | ---: | ---: | ---: | ---: | --- |
| formula_minimum_sample | 604 | 200 | 79% | 95% | `synthetic_simulation_formula_minimum_sample` · `synthetic_effect_validation_v1` |
| planted_effect | 1000 | 200 | 94,5% | 94% | `synthetic_simulation_planted_effect` · `synthetic_effect_validation_v1` |
| negative_control | 1000 | 200 | 4% | 96% | `synthetic_simulation_negative_control` · `synthetic_effect_validation_v1` |

Power đo được ở cỡ mẫu công thức tối thiểu vẫn cần đối chiếu mục tiêu trong bộ lọc. Giữ cả kết quả đó để đánh giá sai số Monte Carlo và thiết kế cỡ mẫu thực tế.

## Chưa thể kết luận

Chưa có bằng chứng để ước lượng hiệu quả phát nhạc hay khả năng giữ chân của SW Music trên người dùng thử. Benchmark đề xuất và phân khúc người nghe cần mẫu công khai đủ cỡ và có thiết kế ngoài thời gian. Độ phủ danh mục cũng chưa cho biết người dùng đã nhìn thấy hay phát những bài nào.

## Quyết định tiếp theo

Kiểm tra đường thu dữ liệu beta từ đồng ý trên server đến phân loại tài khoản, reducer và dashboard. Chọn một vấn đề chất lượng phát để đo trước và sau khi sửa, công bố cỡ mẫu và khoảng tin cậy. Khi mẫu ListenBrainz đủ lớn, dùng cửa sổ rửa để ước lượng quay lại sau lần nghe đầu quan sát được.

Chạy `npm run reports:build`, `npm run reports:notebook` và `npm run reports:audit` để tái tạo báo cáo và [notebook](../notebooks/sw_music_analytics.ipynb).
