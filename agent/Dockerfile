FROM rust:1.89-bookworm as build
WORKDIR /app
COPY . .
RUN cargo build --release

FROM gcr.io/distroless/cc-debian12
WORKDIR /app
COPY --from=build /app/target/release/gpyou-agent /app/agent
USER 65532:65532
EXPOSE 8000
CMD ["/app/agent"]
