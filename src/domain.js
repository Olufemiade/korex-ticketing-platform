import { randomBytes, createHmac, timingSafeEqual } from "node:crypto";

export class AppError extends Error {
  constructor(status, code, message) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

export const makeId = (prefix = "") => prefix + randomBytes(12).toString("hex");
export const makeReference = () => "EVT-" + randomBytes(5).toString("hex").toUpperCase();

export function validateText(value, field, max = 160) {
  if (typeof value !== "string" || !value.trim() || value.trim().length > max) {
    throw new AppError(400, "INVALID_INPUT", `${field} is required and must be at most ${max} characters.`);
  }
  return value.trim();
}

export function validatePositiveInt(value, field, max = 10000) {
  if (!Number.isSafeInteger(value) || value < 1 || value > max) {
    throw new AppError(400, "INVALID_INPUT", `${field} must be a whole number between 1 and ${max}.`);
  }
  return value;
}

export function calculateRefund(amountKobo, eventStart, now = Date.now()) {
  const start = new Date(eventStart).getTime();
  const hours = (start - now) / 3600000;
  if (!Number.isFinite(start) || hours <= 0) return 0;
  if (hours >= 168) return amountKobo;
  if (hours >= 48) return Math.floor(amountKobo * 0.5);
  return 0;
}

export function signTicket(bookingId, secret) {
  const signature = createHmac("sha256", secret).update(bookingId).digest("hex");
  return `${bookingId}.${signature}`;
}

export function verifyTicket(token, secret) {
  if (typeof token !== "string") return null;
  const parts = token.split(".");
  if (parts.length !== 2) return null;
  const expected = createHmac("sha256", secret).update(parts[0]).digest("hex");
  const a = Buffer.from(parts[1]);
  const b = Buffer.from(expected);
  if (a.length !== b.length || !timingSafeEqual(a, b)) return null;
  return parts[0];
}
