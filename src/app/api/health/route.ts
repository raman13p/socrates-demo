import { connection } from "next/server";
import { storage } from "@/lib/storage";

/** Says whether the site can reach its database, without showing any student data. */
export async function GET() {
  await connection();
  try {
    await storage().read("health");
    return Response.json({ database: "ok" });
  } catch (error) {
    console.error("Database check failed", error);
    return Response.json({ database: "unreachable" }, { status: 503 });
  }
}
