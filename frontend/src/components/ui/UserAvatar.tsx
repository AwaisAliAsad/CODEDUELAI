import { assetUrl, User } from "@/lib/api";

/** Profile picture, or the first letter of the name when there is no picture. */
export default function UserAvatar({ user, size = 36 }: { user: User | null; size?: number }) {
  const src = assetUrl(user?.avatar_url ?? null);
  const initial = user?.full_name?.charAt(0).toUpperCase() || "?";

  return src ? (
    // eslint-disable-next-line @next/next/no-img-element
    <img
      src={src}
      alt={user ? `${user.full_name} profile picture` : ""}
      width={size}
      height={size}
      className="shrink-0 rounded-full object-cover"
      style={{ width: size, height: size }}
    />
  ) : (
    <span
      className="flex shrink-0 items-center justify-center rounded-full bg-surface-3 title-4 text-white"
      style={{ width: size, height: size }}
      aria-hidden="true"
    >
      {initial}
    </span>
  );
}
