import { json } from "@remix-run/node";
import { useActionData, useLoaderData } from "@remix-run/react";
import { useEffect, useState } from "react";
import TemplateRenderer from "../components/TemplateRenderer";
import { db } from "../lib/db.server";
import { text, safeMusicUrl } from "../lib/invitations";
import LoopMusic from "../components/LoopMusic";
export async function loader({ request, params }) {
  const invite = await db.invitation.findUnique({
    where: { slug: params.slug },
    include: {
      wishes: {
        where: { approved: true },
        orderBy: { createdAt: "desc" },
        take: 20,
      },
    },
  });
  if (!invite || !invite.published)
    throw new Response("Not found", { status: 404 });

  let publicOrigin = new URL(request.url).origin;

  try {
    const configured = new URL(process.env.APP_URL || "");
    if (configured.protocol === "https:") {
      publicOrigin = configured.origin;
    }
  } catch {
    // Sử dụng domain của request hiện tại.
  }

  const pageUrl = new URL(`/i/${encodeURIComponent(invite.slug)}`, publicOrigin)
    .href;

  return json({ invite, pageUrl });
}

function socialImage(value, pageUrl) {
  if (typeof value !== "string" || !value.trim()) {
    return null;
  }

  try {
    const url = new URL(value.trim(), pageUrl);

    // Ảnh phải truy cập công khai qua HTTPS.
    if (url.protocol !== "https:") return null;

    // Ảnh Cloudinary được chuyển về JPEG 1200x630.
    // c_pad giữ toàn bộ ảnh, không cắt cô dâu/chú rể.
    const match =
      url.hostname === "res.cloudinary.com"
        ? url.pathname.match(/^(\/[^/]+\/image\/upload\/)(v\d+\/.+)$/)
        : null;

    if (match) {
      const filename = match[2].replace(/\.(?:png|jpe?g|webp|avif)$/i, ".jpg");

      url.pathname =
        match[1] +
        "c_pad,w_1200,h_630,b_rgb:fffaf7,q_auto:good,f_jpg/" +
        filename;

      url.search = "";

      return {
        url: url.href,
        mime: "image/jpeg",
        width: 1200,
        height: 630,
      };
    }

    const mime = /\.jpe?g$/i.test(url.pathname)
      ? "image/jpeg"
      : /\.png$/i.test(url.pathname)
      ? "image/png"
      : "";

    return { url: url.href, mime };
  } catch {
    return null;
  }
}

export const meta = ({ data }) => {
  const content = data?.invite?.content || {};

  const pageUrl = data?.pageUrl || "https://thiepcuoionline-beta.vercel.app/";

  const groom = String(content.groom || "Chú rể").trim();

  const bride = String(content.bride || "Cô dâu").trim();

  const title = `Thiệp cưới ${groom} & ${bride} | Lời Hẹn Studio`;

  const description = String(
    content.subtitle ||
      "Trân trọng kính mời bạn đến chung vui trong ngày hạnh phúc.",
  ).trim();

  const gallery = Array.isArray(content.gallery) ? content.gallery : [];

  // Ưu tiên ảnh banner riêng, sau đó ảnh bìa.
  const image = [
    content.shareImage,
    content.coverImage,
    content.calendarImage,
    ...gallery,
  ]
    .map((value) => socialImage(value, pageUrl))
    .find(Boolean) || {
    url: new URL("/og-default.jpg", pageUrl).href,
    mime: "image/jpeg",
    width: 1200,
    height: 630,
  };

  return [
    { title },

    {
      name: "description",
      content: description,
    },

    { property: "og:type", content: "website" },
    { property: "og:locale", content: "vi_VN" },
    { property: "og:title", content: title },
    {
      property: "og:description",
      content: description,
    },
    { property: "og:url", content: pageUrl },

    {
      property: "og:image",
      content: image.url,
    },
    {
      property: "og:image:secure_url",
      content: image.url,
    },
    {
      property: "og:image:alt",
      content: `Thiệp cưới ${groom} và ${bride}`,
    },

    ...(image.mime
      ? [
          {
            property: "og:image:type",
            content: image.mime,
          },
        ]
      : []),

    ...(image.width
      ? [
          {
            property: "og:image:width",
            content: String(image.width),
          },
          {
            property: "og:image:height",
            content: String(image.height),
          },
        ]
      : []),

    {
      name: "twitter:card",
      content: "summary_large_image",
    },
    {
      name: "twitter:title",
      content: title,
    },
    {
      name: "twitter:description",
      content: description,
    },
    {
      name: "twitter:image",
      content: image.url,
    },
  ];
};

export async function action({ request, params }) {
  const invite = await db.invitation.findUnique({
    where: { slug: params.slug },
  });
  if (!invite || !invite.published)
    throw new Response("Not found", { status: 404 });
  const form = await request.formData();
  if (form.get("company"))
    return json({ type: "silent", message: "Cảm ơn bạn!" });
  const guestName = text(form.get("guestName"), 100);
  if (guestName.length < 2)
    return json(
      { type: "error", message: "Vui lòng nhập họ tên hợp lệ." },
      { status: 400 },
    );
  const intent = String(form.get("intent"));
  if (intent === "rsvp" && invite.content.showRsvp) {
    const guestSide =
      String(form.get("guestSide")) === "bride" ? "bride" : "groom";
    const attendance = String(form.get("attendance")) === "no" ? "no" : "yes";
    const partySize = Math.min(
      10,
      Math.max(
        1,
        Number.parseInt(String(form.get("partySize") || "1"), 10) || 1,
      ),
    );
    await db.response.create({
      data: {
        invitationId: invite.id,
        guestName,
        side: guestSide,
        attendance,
        partySize,
        note: text(form.get("note"), 1000),
      },
    });
    return json({
      type: "rsvp",
      message: "Đã gửi xác nhận. Cảm ơn bạn thật nhiều!",
    });
  }
  if (intent === "wish" && invite.content.showWishes) {
    const message = text(form.get("message"), 1000);
    if (message.length < 2)
      return json(
        { type: "error", message: "Lời chúc cần ít nhất 2 ký tự." },
        { status: 400 },
      );
    await db.wish.create({
      data: { invitationId: invite.id, guestName, message, approved: false },
    });
    return json({
      type: "wish",
      message: "Đã gửi lời chúc! Nội dung sẽ hiện sau khi được duyệt.",
    });
  }
  return json(
    { type: "error", message: "Thao tác không hợp lệ." },
    { status: 400 },
  );
}
export default function Published() {
  const { invite } = useLoaderData();
  const feedback = useActionData();
  const [timeLeft, setTimeLeft] = useState(null);

  useEffect(() => {
    if (!invite.content.eventDate) return;
    const calc = () => {
      const remain = new Date(invite.content.eventDate).getTime() - Date.now();
      if (remain <= 0) {
        setTimeLeft("Hạnh phúc đã bắt đầu ♡");
        return;
      }
      const days = Math.floor(remain / 86400000),
        hours = Math.floor((remain % 86400000) / 3600000),
        minutes = Math.floor((remain % 3600000) / 60000);
      setTimeLeft(`${days} ngày · ${hours} giờ · ${minutes} phút`);
    };
    calc();
    const timer = setInterval(calc, 60000);
    return () => clearInterval(timer);
  }, [invite.content.eventDate]);
  return (
    <div className="public-invitation">
      {timeLeft &&
        !["midnight-pearl", "lavender-bloom"].includes(invite.templateId) && (
          <div className="countdown-bar">♡ &nbsp; {timeLeft} &nbsp; ♡</div>
        )}
      <TemplateRenderer
        templateId={invite.templateId}
        content={invite.content}
        wishes={invite.wishes}
        feedback={
          feedback?.type === "error"
            ? { type: "rsvp", message: feedback.message }
            : feedback
        }
      />

      {(invite.content.musicUrl ||
        ["midnight-pearl", "lavender-bloom"].includes(invite.templateId)) && (
        <LoopMusic
          src={safeMusicUrl(invite.content.musicUrl) || "/music/vaycuoi.mp3"}
          start={
            safeMusicUrl(invite.content.musicUrl)
              ? invite.content.musicStart || 0
              : 0
          }
          end={
            safeMusicUrl(invite.content.musicUrl)
              ? invite.content.musicEnd || 0
              : 0
          }
        />
      )}
    </div>
  );
}
