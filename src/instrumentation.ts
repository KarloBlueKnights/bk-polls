export async function register() {
  if (process.env.NEXT_RUNTIME !== "nodejs") return;
  const { startArchive } = await import("@/lib/archive");
  startArchive();
}
