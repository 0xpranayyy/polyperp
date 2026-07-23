export function AuroraBackground() {
  return (
    <div className="absolute inset-0 overflow-hidden pointer-events-none" aria-hidden>
      <div className="absolute top-0 left-1/4 w-[50vw] max-w-[600px] h-[40vh] bg-brand/[0.08] blur-[100px] rounded-full animate-aurora-a" />
      <div className="absolute bottom-0 right-1/4 w-[45vw] max-w-[500px] h-[35vh] bg-green/[0.06] blur-[90px] rounded-full animate-aurora-b" />
      <div className="absolute top-1/3 right-0 w-[30vw] max-w-[400px] h-[30vh] bg-white/[0.05] blur-[80px] rounded-full animate-aurora-c" />
    </div>
  );
}
