import type { NameParts } from "@/features/shared/names/model";

export type Props = {
    uid: string;
    username: string;
    initials: string;
    fullName: string | null;
    name: NameParts;
    phone: string | null;
    email: string | null;
    /** False only on a database without the verified-accounts update. */
    emailVerified: boolean;
    avatarUrl: string | null;
    joined: string;
  };