# Bài 2: Image dev có Rust, Node, Laravel CLI ✅

**Docs:** [installation.md — Installing the Laravel CLI](../../../docs/installation.md#installing-the-laravel-cli), [development.md](../../../docs/development.md#running-your-application-locally)
**Commit:** `3fa2fff` (Setup Docker)

## Mục tiêu
- Toàn bộ toolchain nằm trong Docker, không cài gì lên máy.
- Service `app` có Rust, Node, npm và lệnh `laravel`.

## Đã làm
| File | Thay đổi |
|---|---|
| `docker/dev/Dockerfile` | base `rust:1-trixie`, copy Node từ `node:24-trixie-slim`, cài Laravel CLI |
| `docker-compose.yml` | thêm service `app` (`build: docker/dev`, mount repo vào `/workspace`) |

```dockerfile
FROM node:24-trixie-slim AS node

FROM rust:1-trixie

COPY --from=node /usr/local/bin/node /usr/local/bin/
COPY --from=node /usr/local/lib/node_modules /usr/local/lib/node_modules
RUN ln -s ../lib/node_modules/npm/bin/npm-cli.js /usr/local/bin/npm \
    && ln -s ../lib/node_modules/npm/bin/npx-cli.js /usr/local/bin/npx

RUN curl -fsSL https://laravel.com/install.sh \
    | LARAVEL_CLI_UNMANAGED_INSTALL=/usr/local/bin sh

WORKDIR /workspace
```

## Kiến thức chính
- **Vì sao cần Node:**
  - `laravel new --rust` chạy `npm install`, và bản Rust không có tuỳ chọn `--no-node`.
  - `laravel dev` thực chất là `npm run dev`.
  - Frontend mặc định là Inertia + React + Tailwind, phải có Vite.
- **Vì sao Rust và Node chung một container:** `laravel dev` dùng `nodemon` (Node) để chạy `cargo run` (Rust). Node ở container này không gọi được `cargo` ở container khác. Production thì vẫn tách: Node chỉ dùng ở stage build asset.
- **Node lấy từ image `node:24`:** apt của Debian chỉ có Node v20, thấp hơn mức Laravel yêu cầu.
- **Laravel CLI làm gì:**

  | Lệnh | Tương đương bên PHP |
  |---|---|
  | `laravel new app --rust` | `laravel new` (installer) |
  | `laravel migrate`, `laravel route:list` | `php artisan migrate`, … |
  | `laravel dev` | `composer run dev` |

  Các command như `migrate` nằm sẵn trong binary của app. CLI chỉ là lớp bọc, nên `cargo run -- route:list` cũng chạy được. Riêng `laravel new` thì không có lệnh thay thế.
- **`LARAVEL_CLI_UNMANAGED_INSTALL=/usr/local/bin`:** biến này do cargo-dist sinh ra (tên theo mẫu `<APP>_UNMANAGED_INSTALL`), docs Laravel không ghi. Nó làm 3 việc:
  - cài binary vào `/usr/local/bin` (đã có sẵn trong PATH), thay vì `~/.laravel/bin`
  - không sửa `~/.profile`, vì shell của `RUN` và `docker compose run` không đọc file này
  - không cài bộ tự update. Muốn lên version mới thì build lại image.
- Clippy và rustfmt được thêm vào image ở [bài 10](10-test-va-ci.md).

## Lệnh hay dùng
```bash
docker compose build app
docker compose run --rm app laravel --version
docker compose run --rm app sh -c 'rustc --version; node --version; npm --version'
```
