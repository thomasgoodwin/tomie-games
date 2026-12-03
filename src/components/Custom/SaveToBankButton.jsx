import { useState } from "react";
import { IconButton } from "@chakra-ui/react";
import { FaRegStar, FaStar } from "react-icons/fa";

const SaveToBankButton = ({ bank, link, title, artist, size = "sm" }) => {
  const [status, setStatus] = useState("idle");
  if (!bank?.enabled) {
    return null;
  }
  const saved = bank.isSaved(link);
  const label = status === "error"
    ? "Something went wrong, try again"
    : saved ? "Remove from My Songs" : "Save to My Songs";

  return (
    <IconButton
      size={size}
      variant="ghost"
      flexShrink={0}
      aria-label={label}
      title={label}
      color={status === "error" ? "#EF4444" : saved ? "#FACC15" : "#06B6D4"}
      loading={status === "busy"}
      onClick={async (e) => {
        e.stopPropagation();
        setStatus("busy");
        try {
          await bank.toggle(link, title, artist);
          setStatus("idle");
        } catch {
          setStatus("error");
        }
      }}
    >
      {saved ? <FaStar /> : <FaRegStar />}
    </IconButton>
  );
};

export default SaveToBankButton;
