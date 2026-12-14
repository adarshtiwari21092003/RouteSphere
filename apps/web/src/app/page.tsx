"use client";

import { useEffect, useMemo, useState, type FormEvent } from "react";
import {
  Activity, ArrowDownToLine, ArrowUpRight, Bell, Box, ChevronDown,
  Clock3, LayoutDashboard, LogOut, MapPinned, Package, Plus,
  Search, Settings, Sparkles, Truck, Users, Warehouse, ShieldCheck,
  Eye, EyeOff, RefreshCw
} from "lucide-react";

const API = process.env.NEXT_PUBLIC_API_URL || "http://localhost:4001";

type Role = "ADMIN" | "DISPATCHER" | "DRIVER" | "CUSTOMER";

type User = {
  id: string;
  name: string;
  email: string;
  role: Role;
};

type Shipment = {
  id: string;
  trackingNumber?: string;
  origin?: string;
  destination: string;
  status: string;
  createdAt?: string;
  estimatedDelivery?: string | null;
  actualDelivery?: string | null;
  events?: Array<{
    eventType: string;
    description?: string | null;
    recordedAt: string;
  }>;
};

const nav = [
  ["Overview", LayoutDashboard],
  ["Shipments", Package],
  ["Live Tracking", MapPinned],
  ["Dispatch", Activity],
  ["Fleet & Vehicles", Truck],
  ["Drivers", Users],
  ["Warehouse", Warehouse],
  ["Settings", Settings],
] as const;

async function apiRequest(path: string, options: RequestInit = {}) {
  const response = await fetch(`${API}${path}`, {
    ...options,
    credentials: "include",
    headers: {
      "Content-Type": "application/json",
      ...(options.headers || {}),
    },
  });

  const data = await response.json().catch(() => ({}));

  if (!response.ok) {
    throw new Error(data.error || data.message || `Request failed (${response.status})`);
  }

  return data;
}

function readableStatus(status: string) {
  return status.replaceAll("_", " ").toLowerCase().replace(/\b\w/g, c => c.toUpperCase());
}

function progressFor(status: string) {
  const values: Record<string, number> = {
    CREATED: 5,
    PICKED_UP: 25,
    IN_TRANSIT: 60,
    OUT_FOR_DELIVERY: 85,
    DELIVERED: 100,
    DELAYED: 50,
    CANCELLED: 0,
  };
  return values[status] ?? 0;
}

function initials(name: string) {
  return name.split(" ").filter(Boolean).slice(0, 2).map(part => part[0]).join("").toUpperCase();
}

export default function Home() {
  const [user, setUser] = useState<User | null>(null);
  const [checking, setChecking] = useState(true);
  const [authMode, setAuthMode] = useState<"login" | "register">("login");
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [authBusy, setAuthBusy] = useState(false);
  const [items, setItems] = useState<Shipment[]>([]);
  const [query, setQuery] = useState("");
  const [active, setActive] = useState("Overview");
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");
  const [loadingShipments, setLoadingShipments] = useState(false);
  const [modal, setModal] = useState(false);
  const [origin, setOrigin] = useState("");
  const [destination, setDestination] = useState("");
  const [saving, setSaving] = useState(false);
  const [trackingNumber, setTrackingNumber] = useState("");
  const [trackingResult, setTrackingResult] = useState<Shipment | null>(null);
  const [trackingBusy, setTrackingBusy] = useState(false);

  const isStaff = user?.role === "ADMIN" || user?.role === "DISPATCHER" || user?.role === "DRIVER";
  const canCreate = user?.role === "ADMIN" || user?.role === "DISPATCHER";

  useEffect(() => {
    let alive = true;

    apiRequest("/api/v1/auth/me")
      .then(data => {
        if (alive && data.user) setUser(data.user);
      })
      .catch(() => {
        if (alive) setUser(null);
      })
      .finally(() => {
        if (alive) setChecking(false);
      });

    return () => { alive = false; };
  }, []);

  async function loadShipments() {
    if (!isStaff) return;

    setLoadingShipments(true);
    setError("");

    try {
      const data = await apiRequest("/api/v1/shipments?page=1&limit=100");
      setItems(Array.isArray(data.items) ? data.items : []);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unable to load shipments");
    } finally {
      setLoadingShipments(false);
    }
  }

  useEffect(() => {
    if (user && isStaff) loadShipments();
    else setItems([]);
  }, [user?.id, user?.role]);

  const filtered = useMemo(() => {
    const q = query.toLowerCase().trim();
    if (!q) return items;

    return items.filter(item =>
      [
        item.id,
        item.trackingNumber,
        item.origin,
        item.destination,
        item.status,
      ].join(" ").toLowerCase().includes(q)
    );
  }, [items, query]);

  async function submitAuth(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError("");
    setNotice("");
    setAuthBusy(true);

    try {
      const path = authMode === "login"
        ? "/api/v1/auth/login"
        : "/api/v1/auth/register";

      const payload = authMode === "login"
        ? { email, password }
        : { name, email, password };

      const data = await apiRequest(path, {
        method: "POST",
        body: JSON.stringify(payload),
      });

      setUser(data.user);
      setPassword("");
      setNotice(authMode === "register"
        ? "Account created successfully. Welcome to RouteSphere!"
        : "Signed in successfully.");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Authentication failed");
    } finally {
      setAuthBusy(false);
    }
  }

  async function logout() {
    try {
      await apiRequest("/api/v1/auth/logout", { method: "POST" });
    } catch {
      // Clear local UI even if the server is unreachable.
    }

    setUser(null);
    setItems([]);
    setTrackingResult(null);
    setNotice("You have been signed out.");
    setActive("Overview");
  }

  async function createShipment(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSaving(true);
    setError("");

    try {
      const data = await apiRequest("/api/v1/shipments", {
        method: "POST",
        body: JSON.stringify({
          origin: origin.trim() || "Origin pending",
          destination: destination.trim(),
        }),
      });

      setModal(false);
      setOrigin("");
      setDestination("");
      setNotice(`Shipment ${data.shipment?.trackingNumber || data.trackingNumber || "created"} saved successfully.`);
      await loadShipments();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unable to create shipment");
    } finally {
      setSaving(false);
    }
  }

  async function trackShipment(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!trackingNumber.trim()) return;

    setTrackingBusy(true);
    setError("");
    setTrackingResult(null);

    try {
      const data = await apiRequest(
        `/api/v1/shipments/${encodeURIComponent(trackingNumber.trim())}`
      );
      setTrackingResult(data);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Tracking lookup failed");
    } finally {
      setTrackingBusy(false);
    }
  }

  if (checking) {
    return <main className="auth-screen"><div className="auth-card"><div className="auth-logo">R</div><h2>RouteSphere</h2><p>Restoring your secure session...</p><div className="auth-spinner" /></div></main>;
  }

  if (!user) {
    return (
      <main className="auth-screen">
        <div className="auth-card">
          <div className="auth-brand">
            <div className="auth-logo">R</div>
            <div><b>route<strong>sphere</strong></b><small>LOGISTICS PLATFORM</small></div>
          </div>

          <div className="auth-heading">
            <span className="eyebrow">LOGISTICS COMMAND CENTER</span>
            <h1>{authMode === "login" ? "Welcome back" : "Create your account"}</h1>
            <p>{authMode === "login"
              ? "Sign in to access your RouteSphere workspace."
              : "Create a customer account to start using RouteSphere."}</p>
          </div>

          <div className="auth-tabs">
            <button className={authMode === "login" ? "selected" : ""} onClick={() => { setAuthMode("login"); setError(""); }}>Sign in</button>
            <button className={authMode === "register" ? "selected" : ""} onClick={() => { setAuthMode("register"); setError(""); }}>Create account</button>
          </div>

          <form onSubmit={submitAuth} className="auth-form">
            {authMode === "register" && (
              <label>Full name
                <input required minLength={2} maxLength={80} value={name} onChange={e => setName(e.target.value)} placeholder="Your full name" autoComplete="name" />
              </label>
            )}
            <label>Email address
              <input required type="email" value={email} onChange={e => setEmail(e.target.value)} placeholder="you@example.com" autoComplete="email" />
            </label>
            <label>Password
              <div className="password-wrap">
                <input required minLength={8} type={showPassword ? "text" : "password"} value={password} onChange={e => setPassword(e.target.value)} placeholder="Enter your password" autoComplete={authMode === "login" ? "current-password" : "new-password"} />
                <button type="button" onClick={() => setShowPassword(!showPassword)} aria-label="Toggle password visibility">{showPassword ? <EyeOff size={17}/> : <Eye size={17}/>}</button>
              </div>
            </label>
            {error && <div className="auth-error">{error}</div>}
            {notice && <div className="auth-success">{notice}</div>}
            <button className="auth-submit" disabled={authBusy}>
              {authBusy ? "Please wait..." : authMode === "login" ? "Sign in securely" : "Create customer account"}
              <ArrowUpRight size={16}/>
            </button>
          </form>

          <div className="auth-security"><ShieldCheck size={16}/> Protected session · Secure authentication</div>
          <p className="auth-foot">New registrations receive the CUSTOMER role. Staff access is provisioned separately by an administrator.</p>
        </div>
        <div className="auth-decoration"><span>MOVE SMARTER.</span><b>DELIVER BETTER.</b><p>One workspace for visibility, coordination and logistics operations.</p></div>
      </main>
    );
  }

  const statusCounts = items.reduce<Record<string, number>>((acc, item) => {
    acc[item.status] = (acc[item.status] || 0) + 1;
    return acc;
  }, {});

  const delivered = statusCounts.DELIVERED || 0;
  const activeCount = items.length - delivered - (statusCounts.CANCELLED || 0);
  const displayName = user.name || user.email.split("@")[0];

  return (
    <main className="shell">
      <aside className="side">
        <div className="brand"><b>R</b><span>route<strong>sphere</strong><small>LOGISTICS PLATFORM</small></span></div>
        <div className="workspace">N <span><b>Northstar Logistics</b><small>Workspace</small></span><ChevronDown size={14}/></div>
        <label>WORKSPACE</label>
        {(isStaff ? nav : [["Overview", LayoutDashboard], ["Track Shipment", MapPinned], ["Settings", Settings]] as const).map(([label, Icon]) => (
          <button key={label} onClick={() => { setActive(label); setNotice(""); setError(""); }} className={active === label ? "nav active" : "nav"}>
            <Icon size={17}/>{label}
          </button>
        ))}
        <div className="ai">
          <Sparkles size={18}/>
          <b>RouteSphere AI</b>
          <p>Operational insights and intelligent assistance.</p>
          <button onClick={() => setNotice("AI assistant integration is planned for a later implementation stage.")}>Explore assistant <ArrowUpRight size={12}/></button>
        </div>
        <div className="user">
          <i>{initials(displayName)}</i>
          <span><b>{displayName}</b><small>{user.role}</small></span>
          <button className="logout-icon" title="Sign out" onClick={logout}><LogOut size={16}/></button>
        </div>
      </aside>

      <section className="main">
        <header>
          <span>Workspace / <b>{active}</b></span>
          <div><small>● API session active</small><Bell size={17}/><i>{initials(displayName)}</i></div>
        </header>

        <div className="content">
          <div className="welcome">
            <div>
              <small>ROUTESPHERE WORKSPACE · {user.role}</small>
              <h1>Good to see you, {displayName.split(" ")[0]} <em>✦</em></h1>
              <p>{isStaff ? "Here's the latest information available from your logistics database." : "Track your shipment and stay updated on its delivery journey."}</p>
            </div>
            <div>
              {isStaff && <button className="secondary" onClick={loadShipments}><RefreshCw size={14}/> Refresh</button>}
              {canCreate && <button className="primary" onClick={() => setModal(true)}><Plus size={16}/> Create shipment</button>}
            </div>
          </div>

          {notice && <div className="notice">{notice}<button onClick={() => setNotice("")}>×</button></div>}
          {error && <div className="notice error-notice">{error}<button onClick={() => setError("")}>×</button></div>}

          {isStaff && active !== "Track Shipment" && (
            <>
              <div className="stats">
                <article><small>Total Shipments <Package size={17}/></small><strong>{items.length}</strong><p>Records in database</p></article>
                <article><small>Active Shipments <Truck size={17}/></small><strong>{activeCount}</strong><p>Not yet delivered or cancelled</p></article>
                <article><small>Delivered <Clock3 size={17}/></small><strong>{delivered}</strong><p>Completed records</p></article>
                <article><small>Delayed <Activity size={17}/></small><strong>{statusCounts.DELAYED || 0}</strong><p>Require attention</p></article>
              </div>

              <div className="columns">
                <article className="panel">
                  <div className="panelhead"><span><b>Network overview</b><small>Logistics visibility workspace</small></span><a onClick={() => setActive("Shipments")}>View shipments →</a></div>
                  <div className="map">
                    <div className="legend">● Active routes　 ● Completed　 ● Attention</div>
                    <svg viewBox="0 0 800 350" preserveAspectRatio="none"><path d="M70 270 C170 230 180 90 330 135 S510 275 700 75"/><path className="activepath" d="M70 270 L330 135 L700 75"/></svg>
                    <b className="city c1">BHIWANDI HUB</b><b className="city c2">PUNE</b><b className="city c3">INDORE</b><b className="city c4">JAIPUR</b>
                    <div className="mapstat"><strong>{items.length}</strong><small>database records</small><em>API connected</em></div>
                  </div>
                  <small className="caption">● NETWORK PREVIEW <span>Illustrative map · Live map provider not connected</span></small>
                </article>
                <article className="panel">
                  <div className="panelhead"><span><b>Shipment status</b><small>Current database distribution</small></span></div>
                  {Object.entries(statusCounts).length === 0 && <p className="empty">No shipment records yet.</p>}
                  {Object.entries(statusCounts).map(([status, count]) => (
                    <div className="activity" key={status}><i><Package size={15}/></i><span><b>{readableStatus(status)}</b><small>{count} shipment{count === 1 ? "" : "s"}</small></span></div>
                  ))}
                </article>
              </div>

              <article className="panel table">
                <div className="panelhead">
                  <span><b>{active === "Overview" ? "Recent shipments" : active}</b><small>Records loaded from the RouteSphere API</small></span>
                  <div className="tools"><label><Search size={14}/><input placeholder="Search shipments" value={query} onChange={e => setQuery(e.target.value)}/></label><button className="secondary" onClick={() => setQuery("")}>Clear</button></div>
                </div>
                <div className="scroll">
                  <table>
                    <thead><tr><th>TRACKING ID</th><th>ORIGIN</th><th>DESTINATION</th><th>PROGRESS</th><th>STATUS</th></tr></thead>
                    <tbody>
                      {filtered.map(item => {
                        const status = item.status;
                        return <tr key={item.id}>
                          <td><b className="id">{item.trackingNumber || item.id}</b></td>
                          <td>{item.origin || "—"}</td>
                          <td>{item.destination}</td>
                          <td><div className="progress"><i><span style={{width: `${progressFor(status)}%`}}/></i>{progressFor(status)}%</div></td>
                          <td><em className={`status ${status === "DELAYED" ? "orange" : status === "DELIVERED" ? "green" : "blue"}`}>{readableStatus(status)}</em></td>
                        </tr>;
                      })}
                    </tbody>
                  </table>
                  {!filtered.length && <p className="empty">{loadingShipments ? "Loading shipments..." : "No matching shipment records found."}</p>}
                </div>
                <div className="foot">Showing {filtered.length} API records <span>{loadingShipments ? "Refreshing..." : "Database connected"}</span></div>
              </article>
            </>
          )}

          {(!isStaff || active === "Track Shipment") && (
            <article className="panel tracking-panel">
              <div className="panelhead"><span><b>Track a shipment</b><small>Enter the tracking number to retrieve its latest status.</small></span><MapPinned size={20}/></div>
              <form className="tracking-form" onSubmit={trackShipment}>
                <input required value={trackingNumber} onChange={e => setTrackingNumber(e.target.value)} placeholder="e.g. RS-3253661-6988"/>
                <button className="primary" disabled={trackingBusy}>{trackingBusy ? "Searching..." : "Track shipment"} <ArrowUpRight size={15}/></button>
              </form>
              {trackingResult && (
                <div className="tracking-result">
                  <span className="eyebrow">TRACKING RESULT</span>
                  <h2>{trackingResult.trackingNumber || trackingResult.id}</h2>
                  <div className="tracking-grid">
                    <div><small>Origin</small><b>{trackingResult.origin || "Not specified"}</b></div>
                    <div><small>Destination</small><b>{trackingResult.destination}</b></div>
                    <div><small>Current status</small><b>{readableStatus(trackingResult.status)}</b></div>
                    <div><small>Estimated delivery</small><b>{trackingResult.estimatedDelivery ? new Date(trackingResult.estimatedDelivery).toLocaleString() : "Not available"}</b></div>
                  </div>
                  <h3>Shipment events</h3>
                  {trackingResult.events?.length ? trackingResult.events.map((event, index) => (
                    <div className="activity" key={`${event.eventType}-${index}`}><i><Activity size={15}/></i><span><b>{readableStatus(event.eventType)}</b><small>{event.description || "Shipment update"} · {new Date(event.recordedAt).toLocaleString()}</small></span></div>
                  )) : <p className="empty">No tracking events have been recorded yet.</p>}
                </div>
              )}
            </article>
          )}

          <footer><span>© 2026 RouteSphere Technologies</span><span>Authentication: Active</span><span>Platform status: API connected</span></footer>
        </div>
      </section>

      {modal && canCreate && (
        <div className="backdrop">
          <form className="dialog" onSubmit={createShipment}>
            <h2>Create shipment</h2>
            <p>This record will be saved to the RouteSphere database.</p>
            <label>Origin
              <input value={origin} onChange={e => setOrigin(e.target.value)} placeholder="e.g. Bhopal, Madhya Pradesh"/>
            </label>
            <label>Destination
              <input required minLength={2} value={destination} onChange={e => setDestination(e.target.value)} placeholder="e.g. Mumbai, Maharashtra"/>
            </label>
            <div><button type="button" className="secondary" onClick={() => setModal(false)}>Cancel</button><button className="primary" disabled={saving}>{saving ? "Saving..." : "Save shipment"}</button></div>
          </form>
        </div>
      )}
    </main>
  );
}