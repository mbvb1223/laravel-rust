# Bài 7: Route đầu tiên ✅

**Docs:** [routing.md — Basic routing](../../../docs/routing.md#basic-routing), [routing.md — Route parameters](../../../docs/routing.md#route-parameters), [routing.md — Listing your routes](../../../docs/routing.md#listing-your-routes)
**Commit:** `8cf42bf`

## Mục tiêu
- `GET /hello/{name}` trả về chuỗi `Hello <name>`.

## Đã làm
| File | Thay đổi |
|---|---|
| `app/src/routes/web.rs` | thêm một route dùng closure |

```rust
pub fn routes(route: &mut Router) {
    route.get("/", welcome::show);
    route.get("/hello/{name}", async |Params(name): Params<String>| format!("Hello {name}"));

    route.fallback(async || laravel::abort(404));
}
```

## Kiến thức chính
| Laravel PHP | Laravel for Rust |
|---|---|
| `Route::get('/hello/{name}', fn ($name) => …)` | `route.get("/hello/{name}", async \|Params(name): Params<String>\| …)` |
| `php artisan route:list` | `laravel route:list` |

- `{name}` lấy một đoạn trong URL. `Params<T>` parse đoạn đó thành kiểu `T`. Nếu parse không được (ví dụ `/users/abc` với `Params<u64>`) thì trả 404 và handler không chạy.
- Nhiều tham số thì dùng tuple: `Params((post, comment)): Params<(u64, u64)>`.
- Closure là `async`. Kiểu nào implement response đều return được, ví dụ `String`.
- Không cần restart: `nodemon` thấy `src/` thay đổi nên tự build lại (mất khoảng 6–8s).

## Lệnh hay dùng
```bash
curl http://localhost:8686/hello/Khien
docker compose exec app laravel route:list
docker compose logs app --since 1m | grep -E 'Finished|error'
```
