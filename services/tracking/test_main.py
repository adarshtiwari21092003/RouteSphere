from fastapi.testclient import TestClient
from main import app
client=TestClient(app)
def test_health(): assert client.get("/health").json()["status"]=="ok"
def test_gps_duplicate_and_order():
 client.post("/api/v1/gps/events",json={"event_id":"new1","shipment_id":"S1","latitude":20.1,"longitude":77.1,"recorded_at":"2026-12-14T10:00:00Z"})
 client.post("/api/v1/gps/events",json={"event_id":"old1","shipment_id":"S1","latitude":20.0,"longitude":77.0,"recorded_at":"2026-12-14T09:00:00Z"})
 dup=client.post("/api/v1/gps/events",json={"event_id":"new1","shipment_id":"S1","latitude":20.1,"longitude":77.1,"recorded_at":"2026-12-14T10:00:00Z"})
 assert dup.json()["duplicate"] is True
 assert client.get("/api/v1/gps/S1/latest").json()["event_id"]=="new1"

def test_invalid_latitude_rejected():
    response = client.post("/api/v1/gps/events", json={
        "event_id": "invalid-lat-01",
        "shipment_id": "GPS-VALIDATION-01",
        "latitude": 95,
        "longitude": 77,
        "recorded_at": "2026-12-14T10:00:00Z"
    })
    assert response.status_code == 422


def test_invalid_longitude_rejected():
    response = client.post("/api/v1/gps/events", json={
        "event_id": "invalid-lon-01",
        "shipment_id": "GPS-VALIDATION-02",
        "latitude": 20,
        "longitude": 190,
        "recorded_at": "2026-12-14T10:00:00Z"
    })
    assert response.status_code == 422


def test_latest_returns_404_for_unknown_shipment():
    response = client.get("/api/v1/gps/UNKNOWN-SHIPMENT-404/latest")
    assert response.status_code == 404


def test_history_is_sorted_by_recorded_timestamp():
    shipment_id = "GPS-HISTORY-ORDER-01"

    client.post("/api/v1/gps/events", json={
        "event_id": "history-later-01",
        "shipment_id": shipment_id,
        "latitude": 20.2,
        "longitude": 77.2,
        "recorded_at": "2026-12-14T12:00:00Z"
    })

    client.post("/api/v1/gps/events", json={
        "event_id": "history-earlier-01",
        "shipment_id": shipment_id,
        "latitude": 20.1,
        "longitude": 77.1,
        "recorded_at": "2026-12-14T11:00:00Z"
    })

    response = client.get(f"/api/v1/gps/{shipment_id}/history")

    assert response.status_code == 200
    history = response.json()
    assert len(history) == 2
    assert history[0]["event_id"] == "history-earlier-01"
    assert history[1]["event_id"] == "history-later-01"
