FROM node:24-bookworm-slim AS frontend
WORKDIR /src
COPY frontend/package*.json ./
RUN npm ci --no-audit --no-fund
COPY frontend/ ./
RUN npm run build

FROM golang:1.26-bookworm AS backend
WORKDIR /src
COPY go.mod go.sum ./
RUN go mod download
COPY *.go ./
RUN CGO_ENABLED=0 go build -mod=readonly -trimpath -o /expense-manager .

FROM alpine:3.23
WORKDIR /app
COPY --from=backend /expense-manager ./server
COPY --from=frontend /src/dist ./frontend/dist
ENV GIN_MODE=release
USER 65532:65532
EXPOSE 8080
ENTRYPOINT ["/app/server"]
