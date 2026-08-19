import type { AvInput, AvOutput } from "../models/types";
import { getDevice } from "../state/devices";
import {
  DomainError,
  setInput,
  setPower,
  setVolume,
} from "./deviceService";
import { setRoute } from "./matrixService";

export interface CommandResult {
  ok: boolean;
  text: string;
  data?: unknown;
}

function invalidCommand(): CommandResult {
  return { ok: false, text: "ERR INVALID_COMMAND" };
}

function errorResult(error: unknown): CommandResult {
  if (error instanceof DomainError) {
    return { ok: false, text: `ERR ${error.code}` };
  }
  return { ok: false, text: "ERR INTERNAL_ERROR" };
}

function success(text: string, data: unknown): CommandResult {
  return { ok: true, text, data };
}

export async function executeCommand(line: string): Promise<CommandResult> {
  const trimmed = line.trim();
  if (!trimmed) {
    return invalidCommand();
  }

  const [command, ...args] = trimmed.split(/\s+/);

  try {
    switch (command) {
      case "POWER": {
        if (args.length !== 2 || !["ON", "OFF"].includes(args[1])) {
          return args.length === 2 ? { ok: false, text: "ERR INVALID_POWER" } : invalidCommand();
        }
        const device = setPower(args[0], args[1] === "ON");
        return success(`OK POWER ${args[0]} ${args[1]}`, device);
      }
      case "INPUT": {
        if (args.length !== 2) {
          return invalidCommand();
        }
        const device = setInput(args[0], args[1] as AvInput);
        return success(`OK INPUT ${args[0]} ${args[1]}`, device);
      }
      case "VOLUME": {
        if (args.length !== 2 || !/^-?\d+$/.test(args[1]) || !Number.isSafeInteger(Number(args[1]))) {
          return args.length === 2 ? { ok: false, text: "ERR INVALID_VOLUME" } : invalidCommand();
        }
        const volume = Number(args[1]);
        const device = setVolume(args[0], volume);
        return success(`OK VOLUME ${args[0]} ${volume}`, device);
      }
      case "ROUTE": {
        if (args.length !== 2) {
          return invalidCommand();
        }
        const route = setRoute(args[0] as AvInput, args[1] as AvOutput);
        return success(`OK ROUTE ${args[0]} ${args[1]}`, route);
      }
      case "STATUS": {
        if (args.length !== 1) {
          return invalidCommand();
        }
        const device = getDevice(args[0]);
        if (!device) {
          throw new DomainError(404, "DEVICE_NOT_FOUND", "Device not found");
        }
        return success(`OK STATUS ${args[0]} ${JSON.stringify(device)}`, device);
      }
      default:
        return invalidCommand();
    }
  } catch (error) {
    return errorResult(error);
  }
}
