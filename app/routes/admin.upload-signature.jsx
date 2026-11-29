import { json } from "@remix-run/node";
import { createHash } from "node:crypto";
import { requireAdmin } from "../lib/auth.server";

export async function loader() {
  throw new Response("Method Not Allowed", {
    status: 405,
  });
}

export async function action({ request }) {
  await requireAdmin(request);

  const cloud = process.env.CLOUDINARY_CLOUD_NAME?.trim();
  const apiKey = process.env.CLOUDINARY_API_KEY?.trim();
  const secret = process.env.CLOUDINARY_API_SECRET?.trim();

  if (!cloud || !apiKey || !secret) {
    return json({ error: "Thiếu cấu hình Cloudinary" }, { status: 500 });
  }

  const timestamp = Math.floor(Date.now() / 1000);
  const folder = "loi-hen-weddings";

  const signature = createHash("sha1")
    .update(`folder=${folder}&timestamp=${timestamp}${secret}`)
    .digest("hex");

  return json(
    {
      cloud,
      apiKey,
      timestamp,
      folder,
      signature,
    },
    {
      headers: {
        "Cache-Control": "no-store",
      },
    },
  );
}
