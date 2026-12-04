export interface HvInput {
  identificacion: string;
  informacion: Record<string, unknown>;
}

export interface HvRecord extends HvInput {
  created_at: Date | null;
}

export interface SavedHvRecord {
  record: HvRecord;
  inserted: boolean;
}
