from datetime import datetime, timezone
from fastapi import FastAPI, HTTPException
from pydantic import BaseModel, Field
app=FastAPI(title="RouteSphere Tracking",version="1.0.0")
events={}
latest={}
class GPSUpdate(BaseModel):
 event_id:str=Field(min_length=1,max_length=120)
 shipment_id:str=Field(min_length=1)
 latitude:float=Field(ge=-90,le=90)
 longitude:float=Field(ge=-180,le=180)
 recorded_at:datetime
@app.get("/health")
def health(): return {"status":"ok","service":"tracking"}
@app.post("/api/v1/gps/events")
def ingest(x:GPSUpdate):
 if x.event_id in events:return {"accepted":True,"duplicate":True}
 item=x.model_dump();item["received_at"]=datetime.now(timezone.utc);events[x.event_id]=item
 old=latest.get(x.shipment_id)
 if old is None or x.recorded_at>=old["recorded_at"]:latest[x.shipment_id]=item
 return {"accepted":True,"duplicate":False}
@app.get("/api/v1/gps/{shipment_id}/latest")
def get_latest(shipment_id:str):
 if shipment_id not in latest:raise HTTPException(404,"No GPS event")
 return latest[shipment_id]
@app.get("/api/v1/gps/{shipment_id}/history")
def history(shipment_id:str):
 return sorted([e for e in events.values() if e["shipment_id"]==shipment_id],key=lambda e:e["recorded_at"])
