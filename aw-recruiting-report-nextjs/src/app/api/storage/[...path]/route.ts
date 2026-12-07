import { NextRequest, NextResponse } from "next/server";
import { readStorageFileBuffer } from "@/lib/storage";

export const dynamic = "force-dynamic";

export async function GET(
  _request: NextRequest,
  context: { params: Promise<{ path: string[] }> }
) {
  const { path: pathSegments } = await context.params;

  if (!Array.isArray(pathSegments) || pathSegments.length === 0) {
    return new NextResponse("File path is required", { status: 400 });
  }

  const subPath = pathSegments.join("/");
  const result = await readStorageFileBuffer(subPath);

  if (!result) {
    return new NextResponse("File not found", {
      status: 404,
      headers: {
        "Cache-Control": "no-store, no-cache, must-revalidate",
      },
    });
  }

  return new NextResponse(new Uint8Array(result.buffer), {
    headers: {
      "Content-Type": result.contentType,
      "Cache-Control": "public, max-age=86400",
    },
  });
}

