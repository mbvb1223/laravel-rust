# Lessons / Bài học

Mở `index.html` bằng trình duyệt (double-click). Đổi ngôn ngữ VI/EN ở góc trên, tick ô bên trái khi học xong. Tiến độ lưu trong `localStorage` của trình duyệt.

Open `index.html` in a browser. Switch VI/EN at the top; tick a lesson when you finish it. Progress is stored in the browser's `localStorage`.

## Sửa nội dung / Editing

| File | Vai trò |
|---|---|
| `vi/*.md`, `en/*.md` | nội dung bài, cùng tên file ở hai ngôn ngữ |
| `lessons.json` | nhóm bài, tên bài hai ngôn ngữ, bài nào mặc định đã học |
| `vendor/` | `marked` 18.4.0, `highlight.js` 11.12.0, nhúng vào HTML để chạy offline |
| `index.html` | sinh ra, không sửa tay |

Sửa xong thì build lại:

```bash
python3 -I learning/laravel-rust/build.py
```
