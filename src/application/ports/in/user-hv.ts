import type {
  HvInput,
  HvRecord,
  SavedHvRecord,
} from "../../../domain/model/user-hv.js";

export interface HvUseCases {
  list(): Promise<HvRecord[]>;
  find(identificacion: string): Promise<HvRecord[]>;
  save(input: HvInput): Promise<SavedHvRecord>;
}
