import os
import sqlite3
from datetime import datetime, timezone
from threading import RLock

from fastapi import FastAPI, HTTPException
from pydantic import BaseModel, Field

app = FastAPI(title="RouteSphere Tracking", version="2.0.0")

DB_PATH = os.getenv("TRACKING_DB_PATH", "file:routesphere_tracking?mode=memory&cache=shared")
lock = RLock()

def connect():
    db = sqlite3.connect(DB_PATH, check_same_thread=False, uri=DB_PATH.startswith("file:"))
    db.row_factory = sqlite3.Row
    return db

keeper = connect()  # Keep shared in-memory database alive
with connect() as db:
    db.execute("""
        CREATE TABLE IF NOT EXISTS gps_events (
            event_id TEXT PRIMARY KEY,
            shipment_id TEXT NOT NULL,
            latitude REAL NOT NULL,
            longitude REAL NOT NULL,
            recorded_at TEXT NOT NULL,
            received_at TEXT NOT NULL
        )
    """)
    db.execute("""
        CREATE INDEX IF NOT EXISTS idx_gps_shipment_time
        ON gps_events(shipment_id, recorded_at)
    """)

class GPSUpdate(BaseModel):
    event_id: str = Field(min_length=1, max_length=120)
    shipment_id: str = Field(min_length=1, max_length=120)
    latitude: float = Field(ge=-90, le=90)
    longitude: float = Field(ge=-180, le=180)
    recorded_at: datetime

@app.get("/health")
def health():
    try:
        with connect() as db:
            db.execute("SELECT 1")
        return {"status": "ok", "service": "tracking", "storage": "sqlite"}
    except sqlite3.Error:
        raise HTTPException(503, "Tracking storage unavailable")

@app.post("/api/v1/gps/events")
def ingest(x: GPSUpdate):
    recorded = x.recorded_at
    if recorded.tzinfo is None:
        recorded = recorded.replace(tzinfo=timezone.utc)

    received = datetime.now(timezone.utc)

    with lock, connect() as db:
        existing = db.execute(
            "SELECT event_id FROM gps_events WHERE event_id = ?",
            (x.event_id,)
        ).fetchone()

        if existing:
            return {"accepted": True, "duplicate": True}

        db.execute("""
            INSERT INTO gps_events
            (event_id, shipment_id, latitude, longitude, recorded_at, received_at)
            VALUES (?, ?, ?, ?, ?, ?)
        """, (
            x.event_id,
            x.shipment_id,
            x.latitude,
            x.longitude,
            recorded.isoformat(),
            received.isoformat()
        ))

    return {"accepted": True, "duplicate": False}

@app.get("/api/v1/gps/{shipment_id}/latest")
def get_latest(shipment_id: str):
    with connect() as db:
        row = db.execute("""
            SELECT * FROM gps_events
            WHERE shipment_id = ?
            ORDER BY recorded_at DESC, received_at DESC
            LIMIT 1
        """, (shipment_id,)).fetchone()

    if not row:
        raise HTTPException(404, "No GPS event")

    return dict(row)

@app.get("/api/v1/gps/{shipment_id}/history")
def history(shipment_id: str):
    with connect() as db:
        rows = db.execute("""
            SELECT * FROM gps_events
            WHERE shipment_id = ?
            ORDER BY recorded_at ASC, received_at ASC
        """, (shipment_id,)).fetchall()

    return [dict(row) for row in rows]
