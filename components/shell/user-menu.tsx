import { LogOut } from "lucide-react";
import { signOut } from "@/auth";
import { requireUser } from "@/lib/auth-guard";

export async function UserMenu() {
  const user = await requireUser();
  const initials = (user.name ?? user.email).slice(0, 2).toUpperCase();

  async function doSignOut() {
    "use server";
    await signOut({ redirectTo: "/login" });
  }

  return (
    <div className="flex items-center gap-2">
      <div className="hidden text-right lg:block">
        <p className="text-sm font-medium leading-tight">{user.name ?? user.email.split("@")[0]}</p>
        <p className="text-xs text-ink-mute">{user.email}</p>
      </div>
      {user.image ? (
        // eslint-disable-next-line @next/next/no-img-element -- tiny Google avatar, remote host varies
        <img src={user.image} alt="" className="size-9 rounded-full border border-line-strong" referrerPolicy="no-referrer" />
      ) : (
        <span className="grid size-9 place-items-center rounded-full border border-signal/40 bg-signal/15 font-display text-xs font-semibold text-signal-bright">
          {initials}
        </span>
      )}
      <form action={doSignOut}>
        <button
          type="submit"
          className="grid size-9 place-items-center rounded-xl text-ink-mute transition-colors hover:bg-white/[0.06] hover:text-ink"
          aria-label="Sign out"
          title="Sign out"
        >
          <LogOut className="size-4" aria-hidden />
        </button>
      </form>
    </div>
  );
}
