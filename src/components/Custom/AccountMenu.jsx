import { useState } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { Button, Menu, Portal } from "@chakra-ui/react";
import { useAuth } from "./authContext";
import GoogleSignInButton from "./GoogleSignInButton";

const AccountMenu = () => {
  const { user, room, loading, signOut, resetRoomCode } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const [notice, setNotice] = useState(null);

  const flash = (message) => {
    setNotice(message);
    setTimeout(() => setNotice(null), 2500);
  };

  if (loading) {
    return null;
  }

  if (!user) {
    // the karaoke home page shows its own, bigger sign-in button
    if (location.pathname === "/karaoke") {
      return null;
    }
    return <GoogleSignInButton size="medium" />;
  }

  const roomLink = room ? `${window.location.origin}/karaoke/${room.code}` : "";

  const handleSelect = async ({ value }) => {
    if (value === "room" && room) {
      navigate(`/karaoke/${room.code}`);
    } else if (value === "songs") {
      navigate("/karaoke/my-songs");
    } else if (value === "admin") {
      navigate("/karaoke-admin");
    } else if (value === "copy") {
      try {
        await navigator.clipboard.writeText(roomLink);
        flash("Room link copied");
      } catch {
        flash(roomLink);
      }
    } else if (value === "reset") {
      const ok = window.confirm("Make a new room link? Anyone using the old link will lose access.");
      if (!ok) {
        return;
      }
      try {
        const code = await resetRoomCode();
        navigate(`/karaoke/${code}`);
        flash("New room link made");
      } catch {
        flash("Couldn't reset the room link");
      }
    } else if (value === "signout") {
      signOut();
      navigate("/karaoke");
    }
  };

  return (
    <div style={{ display: "flex", alignItems: "center", gap: ".75rem" }}>
      {notice && <span style={{ fontSize: ".85rem", opacity: 0.8 }}>{notice}</span>}
      <Menu.Root onSelect={handleSelect} positioning={{ placement: "bottom-end" }}>
        <Menu.Trigger asChild>
          <Button variant="ghost" size="sm" gap=".5rem">
            {user.picture && <img
              src={user.picture}
              alt=""
              referrerPolicy="no-referrer"
              style={{ width: "24px", height: "24px", borderRadius: "50%" }}
            />}
            {user.name || user.email}
          </Button>
        </Menu.Trigger>
        <Portal>
          <Menu.Positioner>
            <Menu.Content>
              <Menu.Item value="room">My room</Menu.Item>
              <Menu.Item value="songs">My songs</Menu.Item>
              <Menu.Item value="copy">Copy room link</Menu.Item>
              <Menu.Item value="reset">Reset room link</Menu.Item>
              {user.isAdmin && <Menu.Item value="admin">Song requests</Menu.Item>}
              <Menu.Separator />
              <Menu.Item value="signout">Sign out</Menu.Item>
            </Menu.Content>
          </Menu.Positioner>
        </Portal>
      </Menu.Root>
    </div>
  );
};

export default AccountMenu;
