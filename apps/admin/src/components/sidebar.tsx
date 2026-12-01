"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useState } from "react";
import {
  Activity, BarChart3, Bell, Car, CircleDollarSign, FileClock, Gauge, LayoutDashboard, LifeBuoy, Map, Menu, PiggyBank,
  Settings, Users, Wallet, X,
} from "lucide-react";
import { cx } from "./ui";
import { SignOutButton } from "./sign-out";

const NAV = [
  { section: "Operations", items: [
    { href: "/", label: "Overview", icon: LayoutDashboard },
    { href: "/live", label: "Live trips", icon: Map },
    { href: "/rides", label: "Rides", icon: Activity },
    { href: "/drivers", label: "Drivers", icon: Car },
    { href: "/passengers", label: "Passengers", icon: Users },
  ] },
  { section: "Money", items: [
    { href: "/fares", label: "Fare configuration", icon: Gauge },
    { href: "/finance", label: "Finance", icon: CircleDollarSign },
    { href: "/wallets", label: "Wallets", icon: PiggyBank },
    { href: "/withdrawals", label: "Withdrawals", icon: Wallet },
  ] },
  { section: "Care & governance", items: [
    { href: "/support", label: "Support & disputes", icon: LifeBuoy },
    { href: "/notifications", label: "Notifications", icon: Bell },
    { href: "/reports", label: "Reports", icon: BarChart3 },
    { href: "/settings", label: "Settings", icon: Settings },
    { href: "/audit", label: "Audit log", icon: FileClock },
  ] },
];

export function Sidebar({ name, role, unread }: { name: string; role: string; unread: number }) {
  const path = usePathname();
  const [open, setOpen] = useState(false);
  const nav = (
    <nav className="flex h-full flex-col">
      <div className="flex items-center gap-2.5 px-5 pb-6 pt-6">
        <div className="grid h-9 w-9 place-items-center rounded-xl bg-white p-1"><img src="/logo-mark.png" alt="" className="h-full w-full object-contain" /></div>
        <div>
          <p className="text-[15px] font-semibold leading-tight text-white">WAKA</p>
          <p className="text-xs text-white/50">Admin console</p>
        </div>
      </div>
      <div className="flex-1 space-y-6 overflow-y-auto px-3">
        {NAV.map((g) => (
          <div key={g.section}>
            <p className="px-3 pb-2 text-[11px] font-semibold uppercase tracking-wider text-white/35">{g.section}</p>
            {g.items.map(({ href, label, icon: Icon }) => {
              const active = href === "/" ? path === "/" : path.startsWith(href);
              return (
                <Link key={href} href={href} onClick={() => setOpen(false)}
                  className={cx("mb-0.5 flex items-center gap-3 rounded-xl px-3 py-2 text-sm font-medium transition-colors",
                    active ? "bg-brand text-ink" : "text-white/70 hover:bg-white/5 hover:text-white")}>
                  <Icon size={17} />
                  <span className="flex-1">{label}</span>
                  {href === "/notifications" && unread > 0 && (
                    <span className={cx("rounded-full px-1.5 text-[11px] font-bold", active ? "bg-ink text-white" : "bg-brand text-ink")}>{unread}</span>
                  )}
                </Link>
              );
            })}
          </div>
        ))}
      </div>
      <div className="border-t border-white/10 p-3">
        <div className="px-3 pb-2">
          <p className="truncate text-sm font-medium text-white">{name}</p>
          <p className="text-xs capitalize text-white/50">{role.replace("_", " ")}</p>
        </div>
        <SignOutButton />
      </div>
    </nav>
  );
  return (
    <>
      <aside className="fixed inset-y-0 left-0 hidden w-64 bg-ink lg:block">{nav}</aside>
      <div className="sticky top-0 z-30 flex items-center justify-between border-b border-line bg-white px-4 py-3 lg:hidden">
        <div className="flex items-center gap-2"><img src="/logo-mark.png" alt="" className="h-8 w-8 object-contain" /><span className="font-semibold">WAKA Admin</span></div>
        <button aria-label="Open menu" onClick={() => setOpen(true)} className="rounded-lg p-2 hover:bg-canvas"><Menu size={20} /></button>
      </div>
      {open && (
        <div className="fixed inset-0 z-40 lg:hidden">
          <div className="absolute inset-0 bg-ink/50" onClick={() => setOpen(false)} />
          <aside className="absolute inset-y-0 left-0 w-72 bg-ink">
            <button aria-label="Close menu" onClick={() => setOpen(false)} className="absolute right-3 top-5 rounded-lg p-1 text-white/70"><X size={20} /></button>
            {nav}
          </aside>
        </div>
      )}
    </>
  );
}
