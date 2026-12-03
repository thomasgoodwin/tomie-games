import { useEffect, useMemo, useState } from "react";
import { Link as RouterLink } from "react-router-dom";
import { Button, Input } from "@chakra-ui/react";
import { useAuth } from "@/components/Custom/authContext";
import { apiFetch, apiJson } from "@/components/Custom/karaokeApi";
import GoogleSignInButton from "@/components/Custom/GoogleSignInButton";
import { getYouTubeTitle, isValidUrl } from "@/util";

const rowStyle = {
  display: "flex",
  alignItems: "center",
  gap: ".5rem",
  margin: ".35rem 0px",
  padding: ".5rem .75rem",
  border: "1px solid rgba(6, 182, 212, 0.3)",
  borderLeft: "3px solid #06B6D4",
  borderRadius: "6px",
  background: "rgba(6, 182, 212, 0.06)",
  flexWrap: "wrap",
};

const AddSongForm = ({ token, onAdded }) => {
  const [link, setLink] = useState("");
  const [title, setTitle] = useState("");
  const [artist, setArtist] = useState("");
  const [status, setStatus] = useState("idle");
  const [message, setMessage] = useState(null);
  const linkValid = isValidUrl(link);

  useEffect(() => {
    if (!linkValid || title) {
      return;
    }
    let cancelled = false;
    getYouTubeTitle(link)
      .then((found) => {
        if (!cancelled && found) {
          setTitle((current) => current || found);
        }
      })
      .catch(() => {});
    return () => { cancelled = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [link, linkValid]);

  return (
    <form
      style={{ display: "flex", flexDirection: "column", gap: ".5rem", marginBottom: "1.5rem" }}
      onSubmit={async (e) => {
        e.preventDefault();
        setStatus("saving");
        setMessage(null);
        const response = await apiFetch("/me/songs", { method: "POST", token, json: { link, title, artist } });
        if (!response.ok) {
          setStatus("error");
          setMessage(await response.text());
          return;
        }
        const song = await response.json();
        setStatus("idle");
        setMessage(response.status === 201 ? `Saved "${song.title}"` : `"${song.title}" was already saved`);
        setLink("");
        setTitle("");
        setArtist("");
        onAdded();
      }}
    >
      <Input
        value={link}
        placeholder="Paste a YouTube link..."
        variant="subtle"
        backgroundColor="white"
        color="black"
        onChange={(e) => setLink(e.target.value)}
      />
      <div style={{ display: "flex", gap: ".5rem", flexWrap: "wrap" }}>
        <Input flex="2" minWidth="160px" value={title} placeholder="Title" variant="subtle" backgroundColor="white" color="black" onChange={(e) => setTitle(e.target.value)} />
        <Input flex="2" minWidth="160px" value={artist} placeholder="Artist (optional)" variant="subtle" backgroundColor="white" color="black" onChange={(e) => setArtist(e.target.value)} />
        <Button
          type="submit"
          background="#06B6D4"
          color="white"
          _hover={{ background: "#0891B2" }}
          disabled={!linkValid || !title.trim()}
          loading={status === "saving"}
        >
          Save
        </Button>
      </div>
      {message && <p style={{ fontSize: ".85rem", color: status === "error" ? "#EF4444" : undefined, opacity: status === "error" ? 1 : 0.8 }}>{message}</p>}
    </form>
  );
};

const SongRow = ({ song, token, onChanged, onRemoved }) => {
  const [editing, setEditing] = useState(false);
  const [title, setTitle] = useState(song.title);
  const [artist, setArtist] = useState(song.artist || "");
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [status, setStatus] = useState("idle");

  const save = async () => {
    setStatus("busy");
    try {
      const updated = await apiJson(`/me/songs/${song.id}`, { method: "PATCH", token, json: { title, artist } });
      onChanged(updated);
      setEditing(false);
      setStatus("idle");
    } catch {
      setStatus("error");
    }
  };

  const remove = async () => {
    setStatus("busy");
    const response = await apiFetch(`/me/songs/${song.id}`, { method: "DELETE", token });
    if (response.ok || response.status === 404) {
      onRemoved(song.id);
    } else {
      setStatus("error");
    }
  };

  if (editing) {
    return <div style={rowStyle}>
      <Input size="sm" flex="2" minWidth="140px" value={title} placeholder="Title" onChange={(e) => setTitle(e.target.value)} />
      <Input size="sm" flex="2" minWidth="140px" value={artist} placeholder="Artist" onChange={(e) => setArtist(e.target.value)} />
      <Button size="sm" variant="ghost" onClick={() => {
        setEditing(false);
        setTitle(song.title);
        setArtist(song.artist || "");
        setStatus("idle");
      }}>Cancel</Button>
      <Button
        size="sm"
        background="#06B6D4"
        color="white"
        _hover={{ background: "#0891B2" }}
        disabled={!title.trim()}
        loading={status === "busy"}
        onClick={save}
      >
        Save
      </Button>
      {status === "error" && <span style={{ color: "#EF4444", fontSize: ".8rem", width: "100%" }}>Couldn't save, try again.</span>}
    </div>;
  }

  return <div style={rowStyle}>
    <div style={{ flex: 1, minWidth: 0 }}>
      <div style={{ fontSize: "1rem", fontWeight: "600", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
        {song.title}
      </div>
      <div style={{ fontSize: ".85rem", opacity: 0.75, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
        {song.artist || "Unknown Artist"}
        {" · "}
        <a href={song.link} target="_blank" rel="noreferrer" style={{ color: "#06B6D4" }}>YouTube</a>
      </div>
    </div>
    <Button size="sm" variant="ghost" onClick={() => setEditing(true)}>Edit</Button>
    <Button
      size="sm"
      variant={confirmDelete ? "solid" : "outline"}
      colorPalette="red"
      loading={status === "busy"}
      onClick={() => {
        if (confirmDelete) {
          remove();
        } else {
          setConfirmDelete(true);
          setTimeout(() => setConfirmDelete(false), 3000);
        }
      }}
    >
      {confirmDelete ? "Sure?" : "Delete"}
    </Button>
    {status === "error" && <span style={{ color: "#EF4444", fontSize: ".8rem", width: "100%" }}>Something went wrong, try again.</span>}
  </div>;
};

const MySongs = () => {
  const { token, user, room, loading: authLoading } = useAuth();
  const [songs, setSongs] = useState(null);
  const [error, setError] = useState(null);
  const [filter, setFilter] = useState("");

  const load = async () => {
    try {
      setSongs(await apiJson("/me/songs", { token }));
      setError(null);
    } catch {
      setError("Failed to load your songs.");
    }
  };

  useEffect(() => {
    if (token) {
      load();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [token]);

  const visible = useMemo(() => {
    const q = filter.trim().toLowerCase();
    if (!songs || !q) {
      return songs || [];
    }
    return songs.filter((s) => s.title.toLowerCase().includes(q) || (s.artist || "").toLowerCase().includes(q));
  }, [songs, filter]);

  const heading = <h2 style={{
    fontSize: "2rem",
    fontWeight: "700",
    background: "linear-gradient(135deg, #06B6D4, #0EA5E9)",
    WebkitBackgroundClip: "text",
    WebkitTextFillColor: "transparent",
  }}>My Songs</h2>;

  if (authLoading) {
    return <p>Loading...</p>;
  }

  if (!user) {
    return <div style={{ maxWidth: "480px", margin: "0 auto", padding: "1rem", display: "flex", flexDirection: "column", alignItems: "center", gap: "1rem" }}>
      {heading}
      <p>Sign in to keep a bank of your own songs.</p>
      <GoogleSignInButton size="large" />
    </div>;
  }

  return <div style={{ maxWidth: "720px", margin: "0 auto", padding: "0 1rem 2rem", textAlign: "left" }}>
    <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "1rem" }}>
      {heading}
      {room && <RouterLink to={`/karaoke/${room.code}`} style={{ color: "#06B6D4", fontWeight: "600" }}>Back to my room</RouterLink>}
    </div>
    <p style={{ opacity: 0.8, marginBottom: "1rem" }}>
      Guests in your room can pick from these. Songs you star or paste into a queue land here too.
    </p>
    <AddSongForm token={token} onAdded={load} />
    <Input
      value={filter}
      placeholder="Filter by title or artist..."
      variant="subtle"
      backgroundColor="white"
      color="black"
      onChange={(e) => setFilter(e.target.value)}
    />
    <div style={{ marginTop: ".75rem" }}>
      {!songs && !error && <p>Loading...</p>}
      {error && <p style={{ color: "#EF4444" }}>{error}</p>}
      {songs && songs.length === 0 && <p>No saved songs yet.</p>}
      {songs && songs.length > 0 && visible.length === 0 && <p>No matches.</p>}
      {songs && songs.length > 0 && <p style={{ fontSize: ".85rem", opacity: 0.7 }}>{songs.length} saved</p>}
      {visible.map((song) => (
        <SongRow
          key={song.id}
          song={song}
          token={token}
          onChanged={(updated) => setSongs((prev) => prev.map((s) => (s.id === updated.id ? updated : s)))}
          onRemoved={(id) => setSongs((prev) => prev.filter((s) => s.id !== id))}
        />
      ))}
    </div>
  </div>;
};

export default MySongs;
