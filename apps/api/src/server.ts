import dotenv from "dotenv";
dotenv.config({ path: process.env.ENV_FILE || "../../.env" });
import express from "express";
import cors from "cors";
import helmet from "helmet";
import rateLimit from "express-rate-limit";
import { randomBytes } from "crypto";
import bcrypt from "bcryptjs";
import jwt from "jsonwebtoken";
import { z } from "zod";
import { prisma } from "./lib/prisma";
import { Prisma, UserRole, ShipmentStatus } from "@prisma/client";

const app = express();
const port = Number(process.env.PORT || process.env.API_PORT || 4000);

const JWT_SECRET = process.env.JWT_ACCESS_SECRET;
if (!JWT_SECRET || JWT_SECRET.length < 32) {
  throw new Error("JWT_ACCESS_SECRET must be at least 32 characters.");
}

const COOKIE_NAME = "routesphere_token";
const TOKEN_TTL_MS = 24 * 60 * 60 * 1000;

type SafeUser = {
  id: string;
  name: string;
  email: string;
  role: UserRole;
};

app.use(helmet());
app.use(
  cors({
    origin: process.env.WEB_ORIGIN || "http://localhost:3000",
    credentials: true,
  })
);
app.use(express.json({ limit: "1mb" }));

app.use(
  "/api",
  rateLimit({
    windowMs: 60_000,
    limit: 120,
    standardHeaders: true,
    legacyHeaders: false,
  })
);

const registerSchema = z.object({
  name: z.string().trim().min(2).max(80),
  email: z.string().trim().email().max(160),
  password: z.string().min(8).max(72),
});

const loginSchema = z.object({
  email: z.string().trim().email().max(160),
  password: z.string().min(1).max(72),
});

const updateShipmentStatusSchema = z.object({
  status: z.nativeEnum(ShipmentStatus),
  description: z.string().trim().max(500).optional(),
});
const createShipmentSchema = z.object({
  origin: z.string().trim().min(2).max(150).default("Origin pending"),
  destination: z.string().trim().min(2).max(150),
  recipientName: z.string().trim().max(100).optional(),
  recipientPhone: z.string().trim().max(25).optional(),
  estimatedDelivery: z.string().datetime().optional(),
});

function safeUser(user: SafeUser) {
  return {
    id: user.id,
    name: user.name,
    email: user.email,
    role: user.role,
  };
}

function setAuthCookie(res: express.Response, user: SafeUser) {
  const token = jwt.sign(
    { sub: user.id },
    JWT_SECRET as string,
    { expiresIn: "24h" }
  );

  res.cookie(COOKIE_NAME, token, {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: process.env.NODE_ENV === "production" ? "none" : "lax",
    path: "/",
    maxAge: TOKEN_TTL_MS,
  });
}

function clearAuthCookie(res: express.Response) {
  res.clearCookie(COOKIE_NAME, {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: process.env.NODE_ENV === "production" ? "none" : "lax",
    path: "/",
  });
}

function readCookie(req: express.Request, name: string): string | undefined {
  const header = req.headers.cookie;
  if (!header) return undefined;

  const entry = header.split(";").map((part) => part.trim())
    .find((part) => part.startsWith(`${name}=`));

  if (!entry) return undefined;

  try {
    return decodeURIComponent(entry.slice(name.length + 1));
  } catch {
    return undefined;
  }
}

const requireAuth: express.RequestHandler = async (req, res, next) => {
  try {
    const token = readCookie(req, COOKIE_NAME);

    if (!token) {
      return res.status(401).json({ error: "Authentication required" });
    }

    const payload = jwt.verify(token, JWT_SECRET as string) as jwt.JwtPayload;
    if (!payload.sub || typeof payload.sub !== "string") {
      clearAuthCookie(res);
      return res.status(401).json({ error: "Invalid session" });
    }

    const user = await prisma.user.findUnique({
      where: { id: payload.sub },
      select: { id: true, name: true, email: true, role: true },
    });

    if (!user) {
      clearAuthCookie(res);
      return res.status(401).json({ error: "Account no longer exists" });
    }

    res.locals.authUser = user as SafeUser;
    return next();
  } catch {
    clearAuthCookie(res);
    return res.status(401).json({ error: "Session expired or invalid" });
  }
};

function allowRoles(...roles: UserRole[]): express.RequestHandler {
  return (_req, res, next) => {
    const user = res.locals.authUser as SafeUser | undefined;

    if (!user || !roles.includes(user.role)) {
      return res.status(403).json({ error: "You do not have permission" });
    }

    return next();
  };
}

app.get("/health", (_req, res) => {
  res.json({
    status: "ok",
    service: "routesphere-api",
    database: "postgresql",
  });
});

// Register: public users are always CUSTOMER.
app.post("/api/v1/auth/register", async (req, res) => {
  const parsed = registerSchema.safeParse(req.body);

  if (!parsed.success) {
    return res.status(400).json({
      error: "Invalid registration details",
      details: parsed.error.flatten(),
    });
  }

  try {
    const email = parsed.data.email.toLowerCase();
    const passwordHash = await bcrypt.hash(parsed.data.password, 12);

    const user = await prisma.user.create({
      data: {
        name: parsed.data.name,
        email,
        passwordHash,
        role: UserRole.CUSTOMER,
      },
      select: { id: true, name: true, email: true, role: true },
    });

    setAuthCookie(res, user as SafeUser);
    return res.status(201).json({ user: safeUser(user as SafeUser) });
  } catch (error) {
    if (
      error instanceof Prisma.PrismaClientKnownRequestError &&
      error.code === "P2002"
    ) {
      return res.status(409).json({ error: "An account with this email already exists" });
    }

    console.error("[REGISTER_ERROR]", error);
    return res.status(500).json({ error: "Unable to create account" });
  }
});

// Login
app.post("/api/v1/auth/login", async (req, res) => {
  const parsed = loginSchema.safeParse(req.body);

  if (!parsed.success) {
    return res.status(400).json({ error: "Please enter a valid email and password" });
  }

  try {
    const userRecord = await prisma.user.findUnique({
      where: { email: parsed.data.email.toLowerCase() },
    });

    if (!userRecord) {
      return res.status(401).json({ error: "Invalid email or password" });
    }

    const passwordMatches = await bcrypt.compare(
      parsed.data.password,
      userRecord.passwordHash
    );

    if (!passwordMatches) {
      return res.status(401).json({ error: "Invalid email or password" });
    }

    const user: SafeUser = {
      id: userRecord.id,
      name: userRecord.name,
      email: userRecord.email,
      role: userRecord.role,
    };

    setAuthCookie(res, user);
    return res.json({ user: safeUser(user) });
  } catch (error) {
    console.error("[LOGIN_ERROR]", error);
    return res.status(500).json({ error: "Unable to sign in" });
  }
});

// Current authenticated user
app.get("/api/v1/auth/me", requireAuth, (_req, res) => {
  const user = res.locals.authUser as SafeUser;
  return res.json({ user: safeUser(user) });
});

// Logout
app.post("/api/v1/auth/logout", (_req, res) => {
  clearAuthCookie(res);
  return res.json({ message: "Signed out successfully" });
});

// Shipment list: staff only
app.get(
  "/api/v1/shipments",
  requireAuth,
  allowRoles(UserRole.ADMIN, UserRole.DISPATCHER, UserRole.DRIVER),
  async (req, res) => {
    try {
      const page = Math.max(1, Number(req.query.page) || 1);
      const limit = Math.min(100, Math.max(1, Number(req.query.limit) || 20));

      const [shipments, total] = await Promise.all([
        prisma.shipment.findMany({
          orderBy: { createdAt: "desc" },
          skip: (page - 1) * limit,
          take: limit,
        }),
        prisma.shipment.count(),
      ]);

      return res.json({
        items: shipments.map((shipment) => ({
          ...shipment,
          id: shipment.trackingNumber,
        })),
        pagination: {
          page,
          limit,
          total,
          totalPages: Math.ceil(total / limit),
        },
      });
    } catch (error) {
      console.error("[SHIPMENT_LIST_ERROR]", error);
      return res.status(500).json({ error: "Unable to fetch shipments" });
    }
  }
);

// Shipment creation: ADMIN and DISPATCHER only
app.post(
  "/api/v1/shipments",
  requireAuth,
  allowRoles(UserRole.ADMIN, UserRole.DISPATCHER),
  async (req, res) => {
    const parsed = createShipmentSchema.safeParse(req.body);

    if (!parsed.success) {
      return res.status(400).json({
        error: "Invalid shipment details",
        details: parsed.error.flatten(),
      });
    }

    try {
      const user = res.locals.authUser as SafeUser;
      const trackingNumber =
        `RS-${Date.now().toString().slice(-7)}-${randomBytes(2).toString("hex").toUpperCase()}`;

      const shipment = await prisma.shipment.create({
        data: {
          trackingNumber,
          origin: parsed.data.origin,
          destination: parsed.data.destination,
          recipientName: parsed.data.recipientName,
          recipientPhone: parsed.data.recipientPhone,
          estimatedDelivery: parsed.data.estimatedDelivery
            ? new Date(parsed.data.estimatedDelivery)
            : undefined,
          createdById: user.id,
          events: {
            create: {
              actorId: user.id,
              eventType: "SHIPMENT_CREATED",
              description: "Shipment created successfully",
            },
          },
        },
      });

      return res.status(201).json({
        ...shipment,
        id: shipment.trackingNumber,
      });
    } catch (error) {
      console.error("[SHIPMENT_CREATE_ERROR]", error);
      return res.status(500).json({ error: "Unable to create shipment" });
    }
  }
);

// Shipment lifecycle: controlled status transitions with atomic event history.
const allowedTransitions: Record<ShipmentStatus, ShipmentStatus[]> = {
  [ShipmentStatus.CREATED]: [ShipmentStatus.PICKED_UP, ShipmentStatus.CANCELLED],
  [ShipmentStatus.PICKED_UP]: [ShipmentStatus.IN_TRANSIT, ShipmentStatus.DELAYED],
  [ShipmentStatus.IN_TRANSIT]: [ShipmentStatus.OUT_FOR_DELIVERY, ShipmentStatus.DELAYED],
  [ShipmentStatus.OUT_FOR_DELIVERY]: [ShipmentStatus.DELIVERED, ShipmentStatus.DELAYED],
  [ShipmentStatus.DELAYED]: [ShipmentStatus.IN_TRANSIT, ShipmentStatus.OUT_FOR_DELIVERY, ShipmentStatus.CANCELLED],
  [ShipmentStatus.DELIVERED]: [],
  [ShipmentStatus.CANCELLED]: [],
};

app.patch(
  "/api/v1/shipments/:trackingNumber/status",
  requireAuth,
  allowRoles(UserRole.ADMIN, UserRole.DISPATCHER, UserRole.DRIVER),
  async (req, res) => {
    const parsed = updateShipmentStatusSchema.safeParse(req.body);

    if (!parsed.success) {
      return res.status(400).json({
        error: "Invalid shipment status",
        details: parsed.error.flatten(),
      });
    }

    const user = res.locals.authUser as SafeUser;
    const nextStatus = parsed.data.status;

    try {
      const updated = await prisma.$transaction(async (tx) => {
        const current = await tx.shipment.findUnique({
          where: { trackingNumber: req.params.trackingNumber },
        });

        if (!current) {
          throw new Error("SHIPMENT_NOT_FOUND");
        }

        if (!allowedTransitions[current.status].includes(nextStatus)) {
          throw new Error("INVALID_STATUS_TRANSITION");
        }

        // Drivers may only record operational delivery progress.
        if (
          user.role === UserRole.DRIVER &&
          !(
            [
              ShipmentStatus.PICKED_UP,
              ShipmentStatus.IN_TRANSIT,
              ShipmentStatus.OUT_FOR_DELIVERY,
              ShipmentStatus.DELIVERED,
            ] as ShipmentStatus[]
          ).includes(nextStatus)
        ) {
          throw new Error("DRIVER_STATUS_FORBIDDEN");
        }

        const result = await tx.shipment.update({
          where: { id: current.id },
          data: {
            status: nextStatus,
            actualDelivery:
              nextStatus === ShipmentStatus.DELIVERED
                ? new Date()
                : undefined,
            events: {
              create: {
                actorId: user.id,
                eventType: `STATUS_${nextStatus}`,
                description:
                  parsed.data.description ||
                  `Shipment status changed from ${current.status} to ${nextStatus}`,
              },
            },
          },
          include: {
            events: {
              orderBy: { recordedAt: "desc" },
            },
          },
        });

        return result;
      });

      return res.json({
        message: "Shipment status updated successfully",
        shipment: {
          ...updated,
          id: updated.trackingNumber,
        },
      });
    } catch (error) {
      if (error instanceof Error) {
        if (error.message === "SHIPMENT_NOT_FOUND") {
          return res.status(404).json({ error: "Shipment not found" });
        }

        if (error.message === "INVALID_STATUS_TRANSITION") {
          return res.status(409).json({
            error: "This shipment status transition is not allowed",
          });
        }

        if (error.message === "DRIVER_STATUS_FORBIDDEN") {
          return res.status(403).json({
            error: "Drivers cannot perform this status transition",
          });
        }
      }

      console.error("[SHIPMENT_STATUS_ERROR]", error);
      return res.status(500).json({
        error: "Unable to update shipment status",
      });
    }
  }
);
// Public tracking by tracking number
app.get("/api/v1/shipments/:trackingNumber", async (req, res) => {
  try {
    const shipment = await prisma.shipment.findUnique({
      where: { trackingNumber: req.params.trackingNumber },
      include: {
        events: {
          orderBy: { recordedAt: "desc" },
        },
      },
    });

    if (!shipment) {
      return res.status(404).json({ error: "Shipment not found" });
    }

    return res.json({
      ...shipment,
      id: shipment.trackingNumber,
    });
  } catch (error) {
    console.error("[SHIPMENT_DETAIL_ERROR]", error);
    return res.status(500).json({ error: "Unable to fetch shipment" });
  }
});

app.use(
  (
    error: unknown,
    _req: express.Request,
    res: express.Response,
    _next: express.NextFunction
  ) => {
    console.error("[API_ERROR]", error);

    if (error instanceof Prisma.PrismaClientKnownRequestError) {
      return res.status(400).json({ error: "Database request failed" });
    }

    return res.status(500).json({ error: "Internal server error" });
  }
);

const server = app.listen(port, "0.0.0.0", () => {
  console.log(`RouteSphere API listening on ${port}`);
});

async function shutdown() {
  console.log("Shutting down RouteSphere API...");
  server.close(async () => {
    await prisma.$disconnect();
    process.exit(0);
  });
}

process.on("SIGINT", shutdown);
process.on("SIGTERM", shutdown);