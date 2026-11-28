import Link from "next/link";

export default function NotFound() {
  return (
    <div className="mx-auto flex min-h-[60dvh] max-w-md flex-col items-center justify-center px-4 text-center">
      <div className="font-display text-[80px] font-extrabold leading-none text-white/10">404</div>
      <h1 className="mt-2 font-display text-xl font-bold text-white/80">ไม่พบหน้าที่ต้องการ</h1>
      <p className="mt-1 text-sm text-white/40">This page could not be found.</p>
      <Link href="/" className="mt-6 rounded-xl bg-gradient-to-r from-violet to-[#9d7bff] px-5 py-2.5 text-sm font-semibold text-white">
        กลับหน้าแรก / Home
      </Link>
    </div>
  );
}
