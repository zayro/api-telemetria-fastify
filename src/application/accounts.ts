export interface AccountRegistration {
  username: string;
  email: string;
  password: string;
}

export interface AccountsRepository {
  create(user: AccountRegistration): Promise<boolean>;
  findByEmail(email: string): Promise<{ id: number; email: string } | null>;
  saveReset(id: number, tokenHash: string, expiresAt: Date): Promise<void>;
  resetPassword(tokenHash: string, passwordHash: string): Promise<boolean>;
}

export interface RecoveryMailer {
  send(to: string, resetUrl: string): Promise<void>;
}
