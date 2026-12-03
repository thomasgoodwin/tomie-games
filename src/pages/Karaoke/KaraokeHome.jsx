import { useState } from "react";
import { Navigate, useNavigate } from "react-router-dom";
import { Button, Input } from "@chakra-ui/react";
import { useAuth } from "@/components/Custom/authContext";
import GoogleSignInButton from "@/components/Custom/GoogleSignInButton";
import { DEMO_ROOM } from "@/components/Custom/karaokeApi";

const parseRoomCode = (input) => {
  const trimmed = input.trim();
  const fromLink = trimmed.match(/\/karaoke\/([^/?#]+)/);
  return (fromLink ? fromLink[1] : trimmed).toLowerCase();
};

const cardStyle = {
  display: "flex",
  flexDirection: "column",
  alignItems: "center",
  gap: ".75rem",
  padding: "1.25rem",
  border: "1px solid rgba(6, 182, 212, 0.3)",
  borderLeft: "3px solid #06B6D4",
  borderRadius: "8px",
  background: "rgba(6, 182, 212, 0.06)",
};

const KaraokeHome = () => {
  const { user, room, loading } = useAuth();
  const navigate = useNavigate();
  const [codeInput, setCodeInput] = useState("");

  if (loading) {
    return <p>Loading...</p>;
  }
  if (user && room) {
    return <Navigate to={`/karaoke/${room.code}`} replace />;
  }

  const joinRoom = () => {
    const code = parseRoomCode(codeInput);
    if (code) {
      navigate(`/karaoke/${code}`);
    }
  };

  return <div style={{ maxWidth: "480px", margin: "1rem auto 3rem", padding: "0 1rem", display: "flex", flexDirection: "column", gap: "1.25rem", textAlign: "center" }}>
    <h1 style={{
      fontSize: "2.5rem",
      fontWeight: "700",
      background: "linear-gradient(135deg, #06B6D4, #0EA5E9)",
      WebkitBackgroundClip: "text",
      WebkitTextFillColor: "transparent",
    }}>Karaoke</h1>

    <div style={cardStyle}>
      <div style={{ fontWeight: "600", fontSize: "1.1rem" }}>Host a room</div>
      <p style={{ opacity: 0.8 }}>
        Sign in to get your own room and queue, and a bank of your favorite songs that guests can pick from.
      </p>
      <GoogleSignInButton size="large" />
    </div>

    <div style={cardStyle}>
      <div style={{ fontWeight: "600", fontSize: "1.1rem" }}>Join a room</div>
      <p style={{ opacity: 0.8 }}>Scan the host's QR code, or paste their room link or code.</p>
      <form
        style={{ display: "flex", gap: ".5rem", width: "100%" }}
        onSubmit={(e) => {
          e.preventDefault();
          joinRoom();
        }}
      >
        <Input
          value={codeInput}
          placeholder="Room code or link..."
          variant="subtle"
          backgroundColor="white"
          color="black"
          onChange={(e) => setCodeInput(e.target.value)}
        />
        <Button type="submit" background="#06B6D4" color="white" _hover={{ background: "#0891B2" }} disabled={!codeInput.trim()}>
          Join
        </Button>
      </form>
    </div>

    <Button variant="ghost" alignSelf="center" onClick={() => navigate(`/karaoke/${DEMO_ROOM}`)}>
      Try the demo
    </Button>
  </div>;
};

export default KaraokeHome;
