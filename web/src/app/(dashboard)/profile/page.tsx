"use client";

import Link from "next/link";
import { KeyRound, LogOut, UserRound } from "lucide-react";
import { useAuth } from "@/components/auth/auth-provider";
import { Button } from "@/components/ui/button";

const roles: Record<string, string> = {
    Admin: "Quản trị",
    Manager: "Quản lý",
    Staff: "Nhân viên",
    Kitchen: "Bếp",
    Bar: "Bar",
};

export default function ProfilePage() {
    const { user, logout } = useAuth();
    if (!user) return null;
    return (
        <section className="max-w-3xl space-y-6">
            <h1 className="flex items-center gap-2 text-2xl font-semibold">
                <UserRound size={24} />
                Hồ sơ
            </h1>
            <dl className="divide-y border-y">
                {[
                    ["Tài khoản", user.userName],
                    ["Email", user.email || "Chưa cập nhật"],
                    [
                        "Vai trò",
                        user.roles
                            .map((role) => roles[role] ?? role)
                            .join(", "),
                    ],
                ].map(([label, value]) => (
                    <div
                        key={label}
                        className="grid gap-2 py-4 sm:grid-cols-[10rem_minmax(0,1fr)]"
                    >
                        <dt className="text-sm text-muted-foreground">
                            {label}
                        </dt>
                        <dd className="min-w-0 break-words font-medium [overflow-wrap:anywhere]">
                            {value}
                        </dd>
                    </div>
                ))}
            </dl>
            <div className="flex flex-wrap gap-3">
                <Button asChild variant="outline">
                    <Link href="/profile/password">
                        <KeyRound size={16} />
                        Đổi mật khẩu
                    </Link>
                </Button>
                <Button variant="outline" onClick={() => void logout()}>
                    <LogOut size={16} />
                    Đăng xuất
                </Button>
            </div>
        </section>
    );
}
