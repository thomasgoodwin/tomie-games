import { Button } from "@chakra-ui/react";
import { AnimatePresence, motion } from "motion/react";
import { useState, useEffect, useRef } from "react";
import { isLocalhost } from "@/util";

const END_OF_SONG_CODE = 0;

const getYouTubeVideoID = (url) => {
  try {
    const regex = /(?:youtube\.com\/(?:watch\?v=|embed\/|v\/|shorts\/)|youtu\.be\/)([a-zA-Z0-9_-]{11})/;
    const match = url.match(regex);
    return match ? match[1] : null;
  } catch (e) {
    return null;
  }
}

const loadYouTubeAPI = () => {
  return new Promise((resolve) => {
    if (window.YT && window.YT.Player) {
      resolve();
      return;
    }
    const script = document.createElement("script");
    script.src = "https://www.youtube.com/iframe_api";
    window.onYouTubeIframeAPIReady = () => resolve();
    document.body.appendChild(script);
  });
}

const YouTubePlayer = ({ queue, secret, adminActive, isAdmin, demoMode, onNextSong }) => {
  const playerRef = useRef(null);
  const containerRef = useRef(null);
  const nextSongRef = useRef(null);
  const [started, setStarted] = useState(false);
  const [idle, setIdle] = useState(false);
  const [error, setError] = useState("")
  const apiUrl = isLocalhost() ? import.meta.env.VITE_LOCAL_URL : import.meta.env.VITE_BACKEND_URL;

  const onPlayerStateChange = (e) => {
    if (e.data === END_OF_SONG_CODE) {
      nextSongRef.current?.();
    }
  }

  useEffect(() => {
    let destroyed = false;
    loadYouTubeAPI().then(() => {
      if (destroyed) {
        return;
      }

      playerRef.current = new window.YT.Player(containerRef.current, {
        width: "100%",
        height: "100%",
        playerVars: {
          autoplay: 0,
          mute: 1,
          controls: 1,
          rel: 0,
          modestbranding: 1,
        },
        events: {
          'onStateChange': onPlayerStateChange
        }
      });
    });
    return () => {
      destroyed = true;
      playerRef.current?.destroy();
      playerRef.current = null;
    };
  }, []);

  const startKaraoke = async () => {
    if (!playerRef.current || queue.length === 0) {
      return;
    }
    playerRef.current.unMute();
    playerRef.current.setVolume(100);
    playerRef.current.loadVideoById(getYouTubeVideoID(queue[0].url));
    setStarted(true);
  };

  const nextSong = async () => {
    if (!playerRef.current) {
      return;
    }
    if (demoMode) {
      onNextSong();
    } else {
      const response = await fetch(apiUrl + "/songs/" + queue[0].id + "?played=1", {
        headers: { 'X-Queue-Secret': secret },
        method: 'DELETE',
      });
      if (!response.ok) {
        setError(response.status)
      }
    }
    const nextIndex = 1;
    if (!queue[nextIndex]) {
      setIdle(true);
      return;
    }
    playerRef.current.loadVideoById(getYouTubeVideoID(queue[nextIndex].url));
  };

  nextSongRef.current = nextSong;

  const currentSong = started && !idle ? queue[0] : null;

  useEffect(() => {
    if (started && idle && queue.length > 0 && playerRef.current) {
      playerRef.current.loadVideoById(getYouTubeVideoID(queue[0].url));
      setIdle(false);
    }
  }, [queue, started, idle]);

  return <div style={{ width: "100%", position: "relative" }}>
    <div
      ref={containerRef}
      style={{ width: "100%", aspectRatio: "16 / 9", borderRadius: "8px", overflow: "hidden", border: "2px solid rgba(6, 182, 212, 0.3)" }}
    />
    {currentSong?.youtubeOnly && <div style={{
      display: "flex",
      alignItems: "center",
      justifyContent: "space-between",
      gap: "1rem",
      marginTop: ".75rem",
      padding: ".6rem 1rem",
      borderRadius: "8px",
      background: "rgba(239, 68, 68, 0.12)",
      border: "1px solid rgba(239, 68, 68, 0.45)",
    }}>
      <span>This song can't play in the embedded player.</span>
      <a
        href={`https://www.youtube.com/watch?v=${getYouTubeVideoID(currentSong.url)}`}
        target="_blank"
        rel="noreferrer"
        style={{ color: "#EF4444", fontWeight: "600", whiteSpace: "nowrap" }}
      >
        Open on YouTube
      </a>
    </div>}
    {!started && <div
      style={{ position: "absolute", top: 0, left: 0, width: "100%", aspectRatio: "16 / 9", borderRadius: "8px", cursor: "not-allowed" }}
    />}
    <AnimatePresence mode="wait">
      {started && <motion.div style={{ justifyContent: "right", display: 'flex', marginTop: "1rem" }}>
        <Button
          fontSize={"1.25rem"}
          paddingTop={"0.65rem"}
          paddingBottom={"0.85rem"}
          paddingX={"1.5rem"}
          height={"unset"}
          background={"#06B6D4"}
          color={"white"}
          _hover={{ background: "#0891B2" }}
          borderRadius={"8px"}
          onClick={nextSong}
          disabled={queue.length < 2}
        >
          Next Song
        </Button>
      </motion.div>}
      <motion.div style={{ justifyContent: "center", display: 'flex', marginTop: "1rem" }}>
        <Button
          fontSize={"1.25rem"}
          paddingTop={"0.65rem"}
          paddingBottom={"0.85rem"}
          paddingX={"1.5rem"}
          height={"unset"}
          background={"#06B6D4"}
          color={"white"}
          _hover={{ background: "#0891B2" }}
          borderRadius={"8px"}
          onClick={startKaraoke}
          disabled={started}
        >
          Start Karaoke
        </Button>
      </motion.div>
    </AnimatePresence>
    {error !== "" && <div style={{ color: "red" }}>
      Service Unavailable: {error}
    </div>}
  </div >
}

export default YouTubePlayer;