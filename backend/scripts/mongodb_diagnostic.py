import asyncio

from app.db import mongo


async def main() -> None:
    try:
        await mongo.connect(); health = await mongo.health()
        print(f"Connection status: {'connected' if health.connected else 'failed'}")
        print(f"Database name: {health.database}")
        print(f"Available collections: {', '.join(health.collections) if health.collections else '(none yet)'}")
        print(f"Index initialization: {'complete' if health.indexes_initialized else 'incomplete'}")
    except Exception as exc:
        print("Connection status: failed"); print("Database name: sokvia"); print(f"Safe error: {type(exc).__name__}")
        raise SystemExit(1) from exc
    finally: await mongo.close()


if __name__ == "__main__": asyncio.run(main())
