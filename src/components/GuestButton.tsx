import { signInAsGuest } from "@/app/sign-in/actions";

export default function GuestButton({ className, children }: { className: string; children: React.ReactNode }) {
  return <form action={signInAsGuest}><button type="submit" className={className}>{children}</button></form>;
}
