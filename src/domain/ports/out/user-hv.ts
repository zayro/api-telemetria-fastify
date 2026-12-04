import type { HvInput, HvRecord, SavedHvRecord } from "../../model/user-hv.js";

export interface HvRepository {
  list(): Promise<HvRecord[]>;
  find(identificacion: string): Promise<HvRecord[]>;
  save(input: HvInput): Promise<HvRecord & Pick<SavedHvRecord, "inserted">>;
}
