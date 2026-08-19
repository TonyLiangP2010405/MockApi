import { Request, Response, Router } from "express";
import type { DisplayDevice } from "../models/types";
import { getDevices } from "../state/devices";

export interface DataRecord {
  device: string;
  power: boolean;
  volume: number;
}

export const dataRouter = Router();

export function getDataRecords(): DataRecord[] {
  return getDevices()
    .filter((device): device is DisplayDevice => device.type === "display")
    .map((device) => ({
      device: device.id,
      power: device.power,
      volume: device.volume,
    }));
}

function escapeCsv(value: string): string {
  return /[",\n\r]/.test(value) ? `"${value.replace(/"/g, '""')}"` : value;
}

function escapeXml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

export function serializeCsv(records: DataRecord[] = getDataRecords()): string {
  const rows = records.map((record) => [record.device, String(record.power), String(record.volume)]);
  return ["device,power,volume", ...rows.map((row) => row.map(escapeCsv).join(","))].join("\n") + "\n";
}

export function serializeXml(records: DataRecord[] = getDataRecords()): string {
  const devices = records.map((record) => [
    "<device>",
    `<id>${escapeXml(record.device)}</id>`,
    `<power>${escapeXml(String(record.power))}</power>`,
    `<volume>${escapeXml(String(record.volume))}</volume>`,
    "</device>",
  ].join(""));
  return `<devices>${devices.join("")}</devices>`;
}

export function serializeText(records: DataRecord[] = getDataRecords()): string {
  return records
    .map((record) => `${record.device}: power=${record.power} volume=${record.volume}`)
    .join("\n") + "\n";
}

dataRouter.get("/json", (_req: Request, res: Response) => {
  res.json(getDataRecords());
});

dataRouter.get("/csv", (_req: Request, res: Response) => {
  res.type("text/csv").send(serializeCsv());
});

dataRouter.get("/xml", (_req: Request, res: Response) => {
  res.type("application/xml").send(serializeXml());
});

dataRouter.get("/text", (_req: Request, res: Response) => {
  res.type("text/plain").send(serializeText());
});
