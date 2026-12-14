export interface GuestStore {
  read(): string | undefined;
  write(token: string): void | Promise<void>;
  clear(): void | Promise<void>;
}

export interface Guest {
  token(): string | undefined;
  ensure(): Promise<string>;
  forget(): Promise<void>;
}

export function guestIdentity(store: GuestStore, create: () => Promise<{ token: string }>): Guest {
  let pending: Promise<string> | undefined;

  async function created(): Promise<string> {
    const { token } = await create();
    await store.write(token);
    return token;
  }

  return {
    token: () => store.read(),
    ensure() {
      const existing = store.read();
      if (existing) return Promise.resolve(existing);
      pending ??= created().finally(() => {
        pending = undefined;
      });
      return pending;
    },
    async forget() {
      await store.clear();
    },
  };
}

export async function handOverGuest(
  guest: Guest,
  merge: (token: string) => Promise<unknown>,
  alreadyGone: (error: unknown) => boolean,
): Promise<boolean> {
  const token = guest.token();
  if (!token) return false;
  try {
    await merge(token);
  } catch (error) {
    if (!alreadyGone(error)) return false;
  }
  await guest.forget();
  return true;
}
