import { NextRequest, NextResponse } from "next/server";
import crypto from "node:crypto";
import { saveFileToStorage } from "@/lib/storage";

const MIME_TO_EXT: Record<string, string> = {
  "image/jpeg": ".jpg",
  "image/png": ".png",
  "image/webp": ".webp",
  "image/gif": ".gif",
};

const ALLOWED_MIME_TYPES = new Set(Object.keys(MIME_TO_EXT));

const MAX_FILE_SIZE = 5 * 1024 * 1024; // 5MB

export async function POST(request: NextRequest) {
  try {
    const formData = await request.formData();
    const file = formData.get("file") as File | null;

    if (!file) {
      return NextResponse.json(
        { success: false, message: "No file provided in form-data" },
        { status: 400 }
      );
    }

    if (!ALLOWED_MIME_TYPES.has(file.type)) {
      return NextResponse.json(
        {
          success: false,
          message: `Invalid file type: ${file.type}. Allowed types: JPEG, PNG, WEBP, GIF.`,
        },
        { status: 400 }
      );
    }

    if (file.size > MAX_FILE_SIZE) {
      return NextResponse.json(
        { success: false, message: "File exceeds maximum size of 5MB" },
        { status: 400 }
      );
    }

    const bytes = await file.arrayBuffer();
    const buffer = Buffer.from(bytes);

    // Map validated MIME types directly to an explicit extension dictionary
    const safeExt = MIME_TO_EXT[file.type] || ".jpg";
    const randomHex = crypto.randomBytes(16).toString("hex");
    const fileName = `${Date.now()}-${randomHex}${safeExt}`;

    const saved = await saveFileToStorage(buffer, fileName);

    return NextResponse.json({
      success: true,
      url: saved.url,
      path: saved.relativePath,
      fileName,
      size: file.size,
      mimeType: file.type,
    });
  } catch (error: any) {
    console.error("Error uploading file:", error);
    return NextResponse.json(
      { success: false, message: error?.message || "Failed to upload file" },
      { status: 500 }
    );
  }
}
