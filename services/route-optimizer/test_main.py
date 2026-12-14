from fastapi.testclient import TestClient
from main import app

client = TestClient(app)


def test_health_endpoint():
    response = client.get("/health")
    assert response.status_code == 200
    assert response.json()["service"] == "route-optimizer"


def test_optimize_orders_nearest_stop_first():
    payload = {
        "origin": {"id": "origin", "latitude": 0, "longitude": 0},
        "stops": [
            {"id": "far", "latitude": 0, "longitude": 2},
            {"id": "near", "latitude": 0, "longitude": 1},
        ],
    }

    response = client.post("/api/v1/routes/optimize", json=payload)

    assert response.status_code == 200
    result = response.json()
    assert [stop["id"] for stop in result["ordered_stops"]] == ["near", "far"]
    assert result["estimated_distance_km"] > 0
    assert result["algorithm"] == "nearest-neighbour-baseline"


def test_optimize_empty_stops():
    payload = {
        "origin": {"id": "origin", "latitude": 0, "longitude": 0},
        "stops": [],
    }

    response = client.post("/api/v1/routes/optimize", json=payload)

    assert response.status_code == 200
    assert response.json()["ordered_stops"] == []
    assert response.json()["estimated_distance_km"] == 0


def test_invalid_coordinates_are_rejected():
    payload = {
        "origin": {"id": "origin", "latitude": 100, "longitude": 0},
        "stops": [],
    }

    response = client.post("/api/v1/routes/optimize", json=payload)
    assert response.status_code == 422
