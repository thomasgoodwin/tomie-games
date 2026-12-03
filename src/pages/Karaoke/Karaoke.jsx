import { useEffect, useState } from "react";
import { Link as RouterLink, useParams } from "react-router-dom";
import YouTubePlayer from "../../components/Custom/YoutubePlayer";
import { getYouTubeTitle } from "@/util";
import { useQueueSocket } from "@/components/Custom/useQueueSocket";
import { useAuth } from "@/components/Custom/authContext";
import { useSongBank } from "@/components/Custom/useSongBank";
import { apiFetch, apiJson, DEMO_ROOM } from "@/components/Custom/karaokeApi";
import { v4 as uuidv4 } from 'uuid';
import { motion } from "motion/react";
import {
  Dialog,
  Portal,
  Input,
  Button,
  QrCode
} from '@chakra-ui/react';
import {
  DndContext,
  closestCenter,
  KeyboardSensor,
  PointerSensor,
  useSensor,
  useSensors,
} from '@dnd-kit/core';
import {
  arrayMove,
  SortableContext,
  sortableKeyboardCoordinates,
  verticalListSortingStrategy,
} from '@dnd-kit/sortable';
import SortableItem from "@/components/Custom/SortableItem";
import AddSongModal from "@/components/Custom/AddSongModal";
import { restrictToVerticalAxis } from "@dnd-kit/modifiers";


const fetchQueue = (roomCode) => apiJson("/songs", { roomCode });

const fetchRoom = (roomCode, token, clientId) => apiJson(
  `/room?${new URLSearchParams({ clientId: clientId || "" })}`,
  { roomCode, token }
);

const sendAddRequest = async (roomCode, token, newLink, title, blocked, fromPaste) => {
  const response = await apiFetch("/songs", {
    method: 'POST',
    roomCode,
    token,
    json: {
      id: uuidv4(),
      url: newLink,
      title,
      blocked,
      fromPaste,
    },
  });
  if (!response.ok) {
    throw new Error('Failed to post new song');
  }
};

const ClaimPlayerButton = ({ roomCode, token, clientId, onError }) => {
  return <Button
    fontSize={"1.25rem"}
    padding={"0.75rem 1.5rem"}
    height={"unset"}
    background={"#06B6D4"}
    color={"white"}
    _hover={{ background: "#0891B2" }}
    borderRadius={"8px"}
    onClick={async () => {
      const response = await apiFetch("/room/player", {
        method: 'POST',
        roomCode,
        token,
        json: { clientId },
      });
      if (!response.ok) {
        onError("Couldn't make this device the player.");
      }
    }}
  >
    Play on This Device
  </Button>
};

const RoomMessage = ({ title, children }) => <div style={{ maxWidth: "480px", margin: "3rem auto", padding: "0 1rem", textAlign: "center", display: "flex", flexDirection: "column", gap: "1rem" }}>
  <h2 style={{ fontSize: "1.75rem", fontWeight: "700" }}>{title}</h2>
  {children}
</div>;

const Karaoke = ({ roomCode }) => {
  const demoMode = roomCode === DEMO_ROOM;
  const { token, user, loading: authLoading } = useAuth();
  const bank = useSongBank(demoMode ? null : token);
  const [queue, setQueue] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [notFound, setNotFound] = useState(false);
  const [roomInfo, setRoomInfo] = useState(null);
  const [playerError, setPlayerError] = useState(null);
  const [newLink, setNewLink] = useState("");
  const [manualTitle, setManualTitle] = useState("");
  const [showManualTitleModal, setShowManualTitleModal] = useState(false);
  const [showAddSongModal, setShowAddSongModal] = useState(false);
  const [queueCollapsed, setQueueCollapsed] = useState(false);
  const [clientId] = useState(() => {
    const existing = localStorage.getItem("clientId");
    if (existing) {
      return existing;
    }
    const newId = uuidv4();
    localStorage.setItem("clientId", newId);
    return newId;
  });
  const isAdmin = demoMode || !!roomInfo?.isPlayer;
  const isOwner = !!roomInfo?.isOwner;

  const loadRoom = () => {
    fetchRoom(roomCode, token, clientId)
      .then(setRoomInfo)
      .catch((e) => {
        if (e.status === 404) {
          setNotFound(true);
        }
      });
  };

  const deleteSongLocal = (id) => {
    setQueue((prev) => prev.filter((song) => song.id !== id));
  };

  const addSongWithTitle = async (link, title, blocked = false, fromPaste = false) => {
    if (demoMode) {
      setQueue((prev) => [...prev, { id: uuidv4(), url: link, title, youtubeOnly: blocked }]);
      return true;
    }
    try {
      await sendAddRequest(roomCode, token, link, title, blocked, fromPaste);
      if (fromPaste && token) {
        bank.refresh();
      }
      return true;
    } catch {
      return false;
    }
  }

  const addSongToDB = async (newLink) => {
    const title = await getYouTubeTitle(newLink);
    if (title === undefined) {
      setShowManualTitleModal(true);
      return true;
    }
    const ok = await addSongWithTitle(newLink, title, false, true);
    if (ok) {
      setNewLink("");
    }
    return ok;
  }

  useQueueSocket(demoMode || notFound ? null : roomCode, {
    onSongAdded: (song) => {
      setQueue((prev) => [...prev, song]);
    },
    onSongRemoved: (id) => {
      setQueue((prev) => prev.filter((song) => song.id !== id));
    },
    onAllSongsRemoved: () => {
      setQueue([]);
    },
    onAdminChanged: loadRoom,
    onQueueReordered: (currentIndex, newIndex) => {
      setQueue((prev) => arrayMove(prev, currentIndex, newIndex));
    },
    onRoomClosed: () => {
      setNotFound(true);
    },
  });

  useEffect(() => {
    if (demoMode) {
      setLoading(false);
      return;
    }
    fetchQueue(roomCode)
      .then(data => setQueue(data))
      .catch((e) => {
        if (e.status === 404) {
          setNotFound(true);
        } else {
          setError("Couldn't load this room's queue.");
        }
      })
      .finally(() => setLoading(false));
  }, [roomCode, demoMode]);

  // rerun once sign-in is known, since that decides whether this is the owner
  useEffect(() => {
    if (demoMode || authLoading) {
      return;
    }
    loadRoom();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [roomCode, demoMode, authLoading, token]);

  const sensors = useSensors(
    useSensor(PointerSensor),
    useSensor(KeyboardSensor, {
      coordinateGetter: sortableKeyboardCoordinates,
    })
  );

  const isMobile = navigator.userAgentData?.mobile ?? /Mobi|Android|iPhone|iPad/i.test(navigator.userAgent);
  useEffect(() => {
    if (isMobile) {
      document.getElementById("root").style.padding = "0";
    }
    return () => {
      document.getElementById("root").style.padding = "";
    };
  }, [isMobile]);

  if (loading) {
    return <p>Loading...</p>;
  }
  if (notFound) {
    return <RoomMessage title="Room not found">
      <p>This room link doesn't exist, or the host reset it. Ask the host for the current link.</p>
      <RouterLink to="/karaoke" style={{ color: "#06B6D4", fontWeight: "600" }}>Go to karaoke home</RouterLink>
    </RoomMessage>;
  }
  if (error && !demoMode) {
    return <RoomMessage title="Something went wrong">
      <p>{error}</p>
    </RoomMessage>;
  }

  const handleDragEnd = async (event) => {
    const { active, over } = event;
    if (active.id !== over.id) {
      const currentIndex = queue.findIndex((song) => {
        return song.id === active.id
      });
      const newIndex = queue.findIndex((song) => {
        return song.id === over.id
      });
      if (demoMode) {
        setQueue((prev) => arrayMove(prev, currentIndex, newIndex));
      } else {
        const response = await apiFetch("/songs", {
          method: 'PATCH',
          roomCode,
          json: { currentIndex, newIndex },
        });
        if (!response.ok) {
          setError("Failed to reorder songs")
        }
      }
    }
  }
  const collapsible = isAdmin && !isMobile;

  const queueContent = <>
    {!demoMode && roomInfo?.ownerName && <div style={{ textAlign: "center", opacity: 0.8 }}>
      {isOwner ? "Your room" : `${roomInfo.ownerName}'s room`}
    </div>}
    {!demoMode && <QrCode.Root
      value={`${window.location.origin}/karaoke/${roomCode}`}
      size="md"
      style={{ alignSelf: "center", marginBottom: ".5rem" }}
    >
      <QrCode.Frame>
        <QrCode.Pattern />
      </QrCode.Frame>
    </QrCode.Root>}
    <h2 style={{
      fontSize: "2rem",
      fontWeight: "700",
      background: "linear-gradient(135deg, #06B6D4, #0EA5E9)",
      WebkitBackgroundClip: "text",
      WebkitTextFillColor: "transparent",
      marginBottom: ".25rem",
    }}>Queue</h2>
    <DndContext
      sensors={sensors}
      collisionDetection={closestCenter}
      onDragEnd={handleDragEnd}
      modifiers={[restrictToVerticalAxis]}
    >
      <SortableContext
        items={queue.map((song) => song.id)}
        strategy={verticalListSortingStrategy}
      >
        {queue.map(song => {
          return <SortableItem
            key={song.id}
            id={song.id}
            title={song.title}
            url={song.url}
            youtubeOnly={song.youtubeOnly}
            roomCode={roomCode}
            bank={bank}
            demoMode={demoMode}
            onDelete={deleteSongLocal}
          />
        })}
      </SortableContext>
    </DndContext>
    <Button
      size="md"
      display={"flex"}
      alignItems={"center"}
      justifyContent={"center"}
      fontSize={"1.5rem"}
      lineHeight={"1"}
      height="50px"
      width="50px"
      minWidth="50px"
      alignSelf={"center"}
      paddingTop={"0"}
      paddingBottom={"4px"}
      paddingX={"0"}
      borderRadius={"8px"}
      background={"#06B6D4"}
      color={"white"}
      _hover={{ background: "#0891B2" }}
      onClick={() => setShowAddSongModal(true)}
    >
      +
    </Button>
    {isOwner && !isAdmin && !isMobile && <div style={{ marginTop: "1rem", display: "flex", justifyContent: "center" }}>
      <ClaimPlayerButton
        roomCode={roomCode}
        token={token}
        clientId={clientId}
        onError={setPlayerError}
      />
    </div>}
    {playerError && <p style={{ textAlign: "center", color: "#EF4444", marginTop: ".5rem" }}>{playerError}</p>}
    {!demoMode && !user && !authLoading && <p style={{ textAlign: "center", fontSize: ".85rem", opacity: 0.7, marginTop: "1rem" }}>
      Sign in with Google to host your own room and save songs.
    </p>}
  </>;

  return <div style={{ display: "flex", flexDirection: "column", alignItems: isMobile ? "stretch" : "center", padding: isMobile ? "0" : "0 2rem 2rem 2rem", gap: "1.5rem" }}>
    {demoMode && <div style={{ width: "100%", display: "flex", flexDirection: "column", alignItems: "center", gap: ".75rem" }}>
      <div style={{
        background: "linear-gradient(135deg, #06B6D4, #0EA5E9)",
        color: "#fff",
        padding: ".6rem 1.5rem",
        borderRadius: isMobile ? "0" : "8px",
        fontWeight: "600",
        width: "100%",
        textAlign: "center",
        fontSize: "1rem",
        letterSpacing: ".5px",
      }}>
        Demo mode: changes are local only. <RouterLink to="/karaoke" style={{ textDecoration: "underline" }}>Sign in to host a real room</RouterLink>
      </div>
    </div>}
    <div style={{ display: "flex", flexDirection: isMobile ? "column" : "row", justifyContent: isAdmin ? "space-between" : "center", width: "100%", gap: "2rem" }}>
      <Dialog.Root
        role="alertdialog"
        motionPreset="slide-in-bottom"
        lazyMount
        open={showManualTitleModal}
        onOpenChange={(e) => setShowManualTitleModal(e.open)}
      >
        <Portal>
          <Dialog.Backdrop />
          <Dialog.Positioner>
            <Dialog.Content>
              <Dialog.Header>
                <Dialog.Title>Set a Title Manually</Dialog.Title>
              </Dialog.Header>
              <Dialog.Body>
                <p>
                  This song is blocked by the karaoke site but can still be played on youtube.
                </p>
                <p>
                  Please input a name manually so we know which song it is on the queue.
                </p>
                <p>
                  We'll also send it to the admin so it can be added to the directory.
                </p>
                <Input
                  size="md"
                  value={manualTitle}
                  placeholder="Title..."
                  variant="subtle"
                  backgroundColor={"white"}
                  height="50px"
                  color="black"
                  onChange={(e) => {
                    setManualTitle(e.target.value)
                  }}
                />
              </Dialog.Body>
              <Dialog.Footer>
                <Button
                  disabled={manualTitle.length < 3}
                  variant='ghost'
                  onClick={() => {
                    setShowManualTitleModal(false);
                    addSongWithTitle(newLink, manualTitle, true);
                    setManualTitle("");
                    setNewLink("");
                  }}
                >
                  Confirm
                </Button>
              </Dialog.Footer>

            </Dialog.Content>
          </Dialog.Positioner>
        </Portal>
      </Dialog.Root>
      <AddSongModal
        open={showAddSongModal}
        onOpenChange={setShowAddSongModal}
        roomCode={roomCode}
        token={token}
        isOwner={isOwner}
        bank={bank}
        demoMode={demoMode}
        newLink={newLink}
        setNewLink={setNewLink}
        onAddLink={() => addSongToDB(newLink)}
        onAddKnownSong={addSongWithTitle}
      />
      {isAdmin && <div style={{ flex: isMobile ? undefined : 1, width: isMobile ? "100%" : undefined, minWidth: 0 }}>
        <YouTubePlayer queue={queue} roomCode={roomCode} demoMode={demoMode} onNextSong={() => deleteSongLocal(queue[0]?.id)} />
      </div>}
      {collapsible && <button
        onClick={() => setQueueCollapsed((c) => !c)}
        title={queueCollapsed ? "Show queue" : "Hide queue"}
        style={{
          alignSelf: "center",
          flexShrink: 0,
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          background: "#06B6D4",
          color: "white",
          border: "none",
          borderRadius: "8px",
          width: "28px",
          height: "64px",
          paddingBottom: "4px",
          cursor: "pointer",
          fontSize: "1.4rem",
          lineHeight: "1",
        }}
      >
        {queueCollapsed ? "‹" : "›"}
      </button>}
      {collapsible ? (
        <motion.div
          animate={{ width: queueCollapsed ? 0 : 340, opacity: queueCollapsed ? 0 : 1 }}
          transition={{ type: "tween", duration: 0.3 }}
          style={{ overflow: "hidden", flexShrink: 0, boxSizing: "border-box" }}
        >
          <div style={{ width: 340, display: "flex", flexDirection: "column", gap: ".5rem", boxSizing: "border-box" }}>
            {queueContent}
          </div>
        </motion.div>
      ) : (
        <div style={{ width: isMobile ? "100%" : "75%", display: "flex", flexDirection: "column", gap: ".5rem", padding: isMobile ? "0 1rem" : "0", boxSizing: "border-box" }}>
          {queueContent}
        </div>
      )}
    </div>
  </div>
};

// keyed on the room so switching rooms (or a reset link) starts fresh
const KaraokeRoom = () => {
  const { id } = useParams();
  const roomCode = id.trim().toLowerCase();
  return <Karaoke key={roomCode} roomCode={roomCode} />;
};

export default KaraokeRoom;