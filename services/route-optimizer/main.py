from math import radians,sin,cos,asin,sqrt
from fastapi import FastAPI
from pydantic import BaseModel,Field
app=FastAPI(title="RouteSphere Route Optimizer")
class Stop(BaseModel):
 id:str
 latitude:float=Field(ge=-90,le=90)
 longitude:float=Field(ge=-180,le=180)
class Request(BaseModel):
 origin:Stop
 stops:list[Stop]
def km(a,b):
 x1,y1,x2,y2=map(radians,[a.latitude,a.longitude,b.latitude,b.longitude])
 h=sin((x2-x1)/2)**2+cos(x1)*cos(x2)*sin((y2-y1)/2)**2
 return 6371*2*asin(sqrt(h))
@app.get("/health")
def health():return {"status":"ok","service":"route-optimizer"}
@app.post("/api/v1/routes/optimize")
def optimize(r:Request):
 left=r.stops[:];ordered=[];cur=r.origin;total=0
 while left:
  nxt=min(left,key=lambda s:km(cur,s));total+=km(cur,nxt);ordered.append(nxt);left.remove(nxt);cur=nxt
 return {"ordered_stops":[s.model_dump() for s in ordered],"estimated_distance_km":round(total,2),"algorithm":"nearest-neighbour-baseline","limitations":["No traffic, road graph, capacity or delivery-window constraints"]}
