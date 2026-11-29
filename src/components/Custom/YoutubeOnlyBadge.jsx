import { FaYoutube } from "react-icons/fa";

const YoutubeOnlyBadge = ({ size = "sm" }) => {
  const small = size === "xs";
  return (
    <span
      title="Can't play in the embedded player, plays natively on YouTube"
      style={{
        display: "inline-flex",
        alignItems: "center",
        gap: ".25rem",
        flexShrink: 0,
        padding: small ? "0 .35rem" : ".1rem .45rem",
        borderRadius: "999px",
        background: "rgba(239, 68, 68, 0.15)",
        border: "1px solid rgba(239, 68, 68, 0.45)",
        color: "#EF4444",
        fontSize: small ? ".7rem" : ".75rem",
        fontWeight: "600",
        lineHeight: "1.4",
        whiteSpace: "nowrap",
      }}
    >
      <FaYoutube size={small ? 11 : 13} />
      YouTube
    </span>
  );
};

export default YoutubeOnlyBadge;
