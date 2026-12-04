"use client";

import Link from "next/link";
import { ArrowRight, CalendarDays, RefreshCw } from "lucide-react";
import { usePermissions } from "@/components/permission-provider";
import { Button } from "@/components/ui/button";
import { canAccess, homeForPermissions } from "@/lib/auth/route-permissions";
import { displayDate } from "@/lib/vietnam-date";
import {
    describeBlocker,
    localBusinessDate,
    type BusinessDay,
    type CloseChecklist,
} from "@/features/sales-day/api";
import { blockerDestination } from "@/features/sales-day/blocker-destination";
import { ReadState, useRead } from "./api";

export function OperationsOverview() {
    const { can } = usePermissions();
    return can("salesday.manage") ? (
        <ManagerOverview />
    ) : (
        <div className="space-y-5">
            <h1 className="text-2xl font-semibold">Không gian làm việc</h1>
            <Link
                className="inline-flex min-h-11 items-center gap-2 text-primary underline"
                href={homeForPermissions(can)}
            >
                Mở công việc của tôi <ArrowRight aria-hidden="true" size={18} />
            </Link>
            <div className="flex flex-wrap gap-4">
                {[
                    "/tables",
                    "/orders",
                    "/kitchen",
                    "/menu",
                    "/inventory",
                    "/profile",
                ]
                    .filter((href) => canAccess(href, can))
                    .map((href) => (
                        <Link
                            className="text-sm underline"
                            href={href}
                            key={href}
                        >
                            {
                                {
                                    "/tables": "Bàn",
                                    "/orders": "Đơn hàng",
                                    "/kitchen": "Bếp và Bar",
                                    "/menu": "Thực đơn",
                                    "/inventory": "Kho",
                                    "/profile": "Hồ sơ",
                                }[href]
                            }
                        </Link>
                    ))}
            </div>
        </div>
    );
}

function ManagerOverview() {
    const { can } = usePermissions();
    const day = useRead<BusinessDay | null>("/api/salesday/current");
    return (
        <div className="space-y-6">
            <header className="flex flex-wrap items-center justify-between gap-3">
                <div>
                    <h1 className="text-2xl font-semibold">
                        Tổng quan vận hành
                    </h1>
                    <p className="mt-1 text-sm text-muted-foreground">
                        Ngày lịch {displayDate(localBusinessDate())}
                    </p>
                </div>
                <Link
                    href="/sales-day"
                    className="inline-flex min-h-11 items-center gap-2 rounded-md bg-primary px-4 text-sm font-semibold text-white"
                >
                    <CalendarDays aria-hidden="true" size={16} />
                    Ngày bán
                </Link>
            </header>
            <ReadState {...day} />
            {day.data === null && (
                <p className="border-y py-6 text-sm">
                    Chưa có ngày bán đang mở.{" "}
                    <Link className="text-primary underline" href="/sales-day">
                        Mở ngày bán
                    </Link>
                </p>
            )}
            {day.data && (
                <>
                    <p className="text-sm text-muted-foreground">
                        Ngày nghiệp vụ{" "}
                        <strong className="text-foreground">
                            {displayDate(day.data.businessDate)}
                        </strong>
                        {day.data.businessDate !== localBusinessDate() && (
                            <span className="ml-3 text-warning">
                                Khác ngày lịch hiện tại
                            </span>
                        )}
                    </p>
                    <DayWork
                        key={day.data.id + day.data.status}
                        day={day.data}
                    />
                </>
            )}
            <section className="border-t pt-4">
                <h2 className="text-sm font-semibold">Truy cập nhanh</h2>
                <div className="mt-3 flex flex-wrap gap-5">
                    {[
                        { href: "/menu", label: "Thực đơn" },
                        { href: "/reports", label: "Báo cáo kinh doanh" },
                        { href: "/staff", label: "Tài khoản nhân viên" },
                        { href: "/inventory", label: "Kho" },
                    ]
                        .filter(({ href }) => canAccess(href, can))
                        .map(({ href, label }) => (
                            <Link
                                key={href}
                                href={href}
                                className="inline-flex min-h-11 items-center gap-2 text-sm text-primary"
                            >
                                {label}
                                <ArrowRight aria-hidden="true" size={14} />
                            </Link>
                        ))}
                </div>
            </section>
        </div>
    );
}

function DayWork({ day }: { day: BusinessDay }) {
    const { can } = usePermissions();
    const result = useRead<CloseChecklist>(
        `/api/salesday/${day.id}/close-checklist`,
    );
    const data = result.data?.status === day.status ? result.data : undefined;
    const metrics = [
        ["salesday.open_orders", "Đơn chưa đóng"],
        ["salesday.pending_batches", "Đợt chưa hoàn tất"],
        ["salesday.open_sessions", "Phiên bàn đang mở"],
        ["salesday.pending_fulfillment", "Phần chưa phục vụ"],
    ];
    return (
        <section className="space-y-5" aria-label="Công việc ngày bán">
            <header className="flex items-center justify-between gap-3">
                <h2 className="text-lg font-semibold">Việc cần xử lý</h2>
                <Button
                    variant="outline"
                    size="icon"
                    aria-label="Cập nhật tổng quan"
                    title="Cập nhật tổng quan"
                    onClick={result.reload}
                >
                    <RefreshCw aria-hidden="true" size={16} />
                </Button>
            </header>
            <ReadState {...result} />
            {result.data && !data && (
                <p role="status">
                    Ngày bán vừa thay đổi.{" "}
                    <Link className="underline" href="/sales-day">
                        Mở trạng thái mới
                    </Link>
                </p>
            )}
            {data && (
                <>
                    <dl className="grid grid-cols-2 gap-4 border-y py-5 lg:grid-cols-4">
                        {metrics.map(([code, label]) => (
                            <div key={code}>
                                <dt className="text-sm text-muted-foreground">
                                    {label}
                                </dt>
                                <dd className="mt-2 text-2xl font-semibold tabular-nums">
                                    {data.blockers.find(
                                        (item) => item.code === code,
                                    )?.count ?? 0}
                                </dd>
                            </div>
                        ))}
                    </dl>
                    <ul className="divide-y">
                        {data.blockers.map((item) => {
                            const destination = blockerDestination(item.code);
                            return (
                                <li
                                    key={item.code}
                                    className="flex flex-wrap items-center justify-between gap-3 py-3"
                                >
                                    <span className="text-sm font-medium">
                                        {describeBlocker(
                                            item.code,
                                            Number(item.count),
                                        )}
                                    </span>
                                    {destination &&
                                        canAccess(destination.href, can) && (
                                            <Link
                                                href={destination.href}
                                                className="inline-flex min-h-11 items-center gap-2 text-sm text-primary"
                                            >
                                                {destination.label}
                                                <ArrowRight
                                                    aria-hidden="true"
                                                    size={16}
                                                />
                                            </Link>
                                        )}
                                </li>
                            );
                        })}
                    </ul>
                    {data.blockers.length === 0 && (
                        <p className="text-success">
                            Không còn điều kiện chặn trong lần đối chiếu này.
                        </p>
                    )}
                </>
            )}
        </section>
    );
}
