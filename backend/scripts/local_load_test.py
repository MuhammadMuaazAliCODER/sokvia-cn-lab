"""Bounded, read-only local load smoke test for Sokvia REST and WebSocket paths."""

import argparse
import asyncio
import getpass
import json
import statistics
import time
from urllib.parse import urlparse
from uuid import uuid4

import httpx
import websockets


def percentile(values: list[float], percentage: float) -> float:
    ordered = sorted(values)
    return ordered[min(len(ordered) - 1, int((len(ordered) - 1) * percentage))]


async def login(client: httpx.AsyncClient, username: str, password: str) -> str:
    response = await client.post("/auth/login", json={"identifier": username, "password": password})
    response.raise_for_status()
    return response.json()["accessToken"]


async def rest_load(
    client: httpx.AsyncClient, tokens: list[str], requests: int, concurrency: int,
) -> tuple[list[float], list[str]]:
    semaphore = asyncio.Semaphore(concurrency)
    timings: list[float] = []
    errors: list[str] = []
    paths = ("/conversations", "/notifications/unread-count", "/users/search?q=muaaz")

    async def request(index: int) -> None:
        async with semaphore:
            started = time.perf_counter()
            try:
                response = await client.get(
                    paths[index % len(paths)],
                    headers={"Authorization": f"Bearer {tokens[index % len(tokens)]}"},
                )
                if response.status_code != 200:
                    errors.append(f"{response.request.url.path}:{response.status_code}")
            except Exception as exc:  # noqa: BLE001 - load reports transport failures by type
                errors.append(type(exc).__name__)
            finally:
                timings.append((time.perf_counter() - started) * 1_000)

    await asyncio.gather(*(request(index) for index in range(requests)))
    return timings, errors


async def websocket_load(
    client: httpx.AsyncClient, tokens: list[str], ws_url: str, connections: int, concurrency: int,
) -> tuple[list[float], list[str]]:
    semaphore = asyncio.Semaphore(concurrency)
    timings: list[float] = []
    errors: list[str] = []

    async def connect(index: int) -> None:
        async with semaphore:
            started = time.perf_counter()
            try:
                ticket_response = await client.post(
                    "/auth/ws-ticket",
                    headers={"Authorization": f"Bearer {tokens[index % len(tokens)]}"},
                )
                ticket_response.raise_for_status()
                ticket = ticket_response.json()["ticket"]
                async with websockets.connect(f"{ws_url}?ticket={ticket}", open_timeout=10) as socket:
                    ready = json.loads(await asyncio.wait_for(socket.recv(), timeout=10))
                    if ready.get("type") != "connection.ready":
                        raise RuntimeError("connection.ready was not received")
                    correlation = str(uuid4())
                    await socket.send(json.dumps({
                        "id": str(uuid4()), "type": "ping", "correlationId": correlation,
                        "timestamp": "2026-01-01T00:00:00Z", "payload": {},
                    }))
                    while True:
                        event = json.loads(await asyncio.wait_for(socket.recv(), timeout=10))
                        if event.get("type") == "pong" and event.get("correlationId") == correlation:
                            break
            except Exception as exc:  # noqa: BLE001 - load reports transport failures by type
                errors.append(type(exc).__name__)
            finally:
                timings.append((time.perf_counter() - started) * 1_000)

    await asyncio.gather(*(connect(index) for index in range(connections)))
    return timings, errors


async def run(args: argparse.Namespace) -> int:
    parsed = urlparse(args.api_base)
    if parsed.hostname not in {"127.0.0.1", "localhost", "::1"}:
        raise SystemExit("Refusing to load test a non-local API")
    password = getpass.getpass("Shared test-account password: ")
    async with httpx.AsyncClient(base_url=args.api_base, timeout=20) as client:
        tokens = [await login(client, username, password) for username in args.users]
        rest_timings, rest_errors = await rest_load(client, tokens, args.requests, args.concurrency)
        ws_timings, ws_errors = await websocket_load(
            client, tokens, args.ws_url, args.ws_connections, args.ws_concurrency,
        )
    print(f"Authenticated accounts: {len(tokens)}")
    print(
        f"REST: {len(rest_timings)} requests, {len(rest_errors)} errors, "
        f"mean={statistics.mean(rest_timings):.1f}ms, p50={percentile(rest_timings, .50):.1f}ms, "
        f"p95={percentile(rest_timings, .95):.1f}ms, max={max(rest_timings):.1f}ms"
    )
    print(
        f"WebSocket: {len(ws_timings)} connect/ping cycles, {len(ws_errors)} errors, "
        f"mean={statistics.mean(ws_timings):.1f}ms, p50={percentile(ws_timings, .50):.1f}ms, "
        f"p95={percentile(ws_timings, .95):.1f}ms, max={max(ws_timings):.1f}ms"
    )
    if rest_errors: print(f"REST error samples: {rest_errors[:5]}")
    if ws_errors: print(f"WebSocket error samples: {ws_errors[:5]}")
    return 1 if rest_errors or ws_errors else 0


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--api-base", default="http://127.0.0.1:8000/api/v1")
    parser.add_argument("--ws-url", default="ws://127.0.0.1:8000/ws")
    parser.add_argument("--users", nargs="+", required=True)
    parser.add_argument("--requests", type=int, default=300)
    parser.add_argument("--concurrency", type=int, default=20)
    parser.add_argument("--ws-connections", type=int, default=30)
    parser.add_argument("--ws-concurrency", type=int, default=10)
    args = parser.parse_args()
    if min(args.requests, args.concurrency, args.ws_connections, args.ws_concurrency) < 1:
        raise SystemExit("Load values must be positive")
    raise SystemExit(asyncio.run(run(args)))


if __name__ == "__main__":
    main()
