export interface AuthUser {
  id_users: number;
  username: string;
  email: string;
  nombrecompleto: string;
}

export interface AuthProfile {
  user: AuthUser;
  roles: string[];
  conf: {
    permissions: string[];
    menu: { menu: string; link: string; icon: string }[];
  };
}

export interface AuthRepository {
  findCredentials(
    username: string,
  ): Promise<{ id: number; password: string } | null>;
  findProfile(id: number): Promise<AuthProfile | null>;
}
