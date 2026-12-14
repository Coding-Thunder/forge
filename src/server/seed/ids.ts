import "server-only";
import { Types } from "mongoose";
import { hashText } from "./random";

/**
 * ObjectIds for demo documents: the document's own creation second, five
 * bytes derived from the batch id and a running counter. Ids therefore sort
 * like their `createdAt`, never collide with another batch, and need no
 * randomness from outside the generator.
 */
export class IdFactory {
  private counter = 0;
  private readonly salt: Uint8Array;

  constructor(batchId: string) {
    const first = hashText(`${batchId}/ids/a`);
    const second = hashText(`${batchId}/ids/b`);
    this.salt = new Uint8Array([first >>> 24, (first >>> 16) & 0xff, (first >>> 8) & 0xff, first & 0xff, second & 0xff]);
  }

  next(at: Date): Types.ObjectId {
    const bytes = new Uint8Array(12);
    const seconds = Math.max(0, Math.floor(at.getTime() / 1000)) >>> 0;
    bytes[0] = seconds >>> 24;
    bytes[1] = (seconds >>> 16) & 0xff;
    bytes[2] = (seconds >>> 8) & 0xff;
    bytes[3] = seconds & 0xff;
    bytes.set(this.salt, 4);
    const count = this.counter;
    this.counter = (this.counter + 1) % 0x1000000;
    bytes[9] = (count >>> 16) & 0xff;
    bytes[10] = (count >>> 8) & 0xff;
    bytes[11] = count & 0xff;
    return new Types.ObjectId(bytes);
  }
}
