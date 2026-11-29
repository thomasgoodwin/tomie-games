import { useCallback, useEffect, useState } from "react";
import { Button, Input, Tabs } from "@chakra-ui/react";
import { isLocalhost } from "@/util";

const KEY_STORAGE = "karaokeAdminKey";
const STATUSES = [
  { value: "pending", label: "Pending" },
  { value: "approved", label: "Approved" },
  { value: "rejected", label: "Rejected" },
];

const readStoredKey = () => {
  try {
    return localStorage.getItem(KEY_STORAGE) || "";
  } catch {
    return "";
  }
};

const storeKey = (key) => {
  try {
    if (key) {
      localStorage.setItem(KEY_STORAGE, key);
    } else {
      localStorage.removeItem(KEY_STORAGE);
    }
  } catch {
    // storage can be blocked, the key then only lasts for this visit
  }
};

const formatDate = (timestamp) => {
  if (!timestamp) {
    return "";
  }
  return new Date(timestamp).toLocaleString([], { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
};

const RequestCard = ({ request, onApprove, onReject }) => {
  const [title, setTitle] = useState(request.title ?? request.requestedTitle);
  const [artist, setArtist] = useState(request.artist ?? "");
  const [language, setLanguage] = useState(request.language ?? "English");
  // idle | saving | error
  const [status, setStatus] = useState("idle");
  const canApprove = title.trim() && artist.trim() && status !== "saving";

  const run = async (action) => {
    setStatus("saving");
    const ok = await action();
    if (!ok) {
      setStatus("error");
    }
  };

  return (
    <div style={{
      display: "flex",
      gap: "1rem",
      padding: "1rem",
      margin: ".75rem 0",
      border: "1px solid rgba(6, 182, 212, 0.3)",
      borderLeft: "3px solid #06B6D4",
      borderRadius: "8px",
      background: "rgba(6, 182, 212, 0.06)",
      flexWrap: "wrap",
    }}>
      <a href={`https://www.youtube.com/watch?v=${request.videoId}`} target="_blank" rel="noreferrer" style={{ flexShrink: 0 }}>
        <img
          src={`https://i.ytimg.com/vi/${request.videoId}/mqdefault.jpg`}
          alt=""
          style={{ width: "200px", maxWidth: "100%", aspectRatio: "16 / 9", objectFit: "cover", borderRadius: "6px" }}
        />
      </a>
      <div style={{ flex: 1, minWidth: "240px", display: "flex", flexDirection: "column", gap: ".5rem", textAlign: "left" }}>
        <div style={{ fontSize: ".85rem", opacity: 0.8 }}>
          Requested as <strong>"{request.requestedTitle}"</strong>
          {request.requestCount > 1 && <span> · {request.requestCount} requests</span>}
          <span> · {formatDate(request.createdAt)}</span>
          {" · "}
          <a href={`https://www.youtube.com/watch?v=${request.videoId}`} target="_blank" rel="noreferrer" style={{ color: "#06B6D4" }}>
            Open on YouTube
          </a>
        </div>
        <div style={{ display: "flex", gap: ".5rem", flexWrap: "wrap" }}>
          <Input size="sm" flex="2" minWidth="160px" placeholder="Song title" value={title} onChange={(e) => setTitle(e.target.value)} />
          <Input size="sm" flex="2" minWidth="160px" placeholder="Artist" value={artist} onChange={(e) => setArtist(e.target.value)} />
          <Input
            size="sm"
            flex="1"
            minWidth="120px"
            placeholder="Language"
            list="karaoke-admin-languages"
            value={language}
            onChange={(e) => setLanguage(e.target.value)}
          />
        </div>
        <div style={{ display: "flex", gap: ".5rem", alignItems: "center", justifyContent: "flex-end" }}>
          {status === "error" && <span style={{ color: "#EF4444", fontSize: ".85rem", marginRight: "auto" }}>Something went wrong, try again.</span>}
          {request.status !== "rejected" && <Button
            size="sm"
            variant="outline"
            colorPalette="red"
            disabled={status === "saving"}
            onClick={() => run(() => onReject(request))}
          >
            {request.status === "approved" ? "Remove from directory" : "Reject"}
          </Button>}
          <Button
            size="sm"
            background="#06B6D4"
            color="white"
            _hover={{ background: "#0891B2" }}
            disabled={!canApprove}
            loading={status === "saving"}
            onClick={() => run(() => onApprove(request, { title, artist, language }))}
          >
            {request.status === "approved" ? "Save" : "Approve"}
          </Button>
        </div>
      </div>
    </div>
  );
};

const KaraokeAdmin = () => {
  const apiUrl = isLocalhost() ? import.meta.env.VITE_LOCAL_URL : import.meta.env.VITE_BACKEND_URL;
  const [adminKey, setAdminKey] = useState(readStoredKey);
  const [keyInput, setKeyInput] = useState("");
  const [status, setStatus] = useState("pending");
  const [requests, setRequests] = useState([]);
  const [languages, setLanguages] = useState([]);
  const [counts, setCounts] = useState({});
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(null);

  const adminFetch = useCallback((path, options = {}) => fetch(`${apiUrl}${path}`, {
    ...options,
    headers: { "Content-Type": "application/json", "X-Admin-Key": adminKey, ...options.headers },
  }), [apiUrl, adminKey]);

  const signOut = () => {
    storeKey("");
    setAdminKey("");
  };

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const response = await adminFetch(`/admin/song-requests?status=${status}`);
      if (response.status === 403) {
        storeKey("");
        setAdminKey("");
        setError("That admin key was rejected.");
        return;
      }
      if (!response.ok) {
        throw new Error(await response.text());
      }
      const data = await response.json();
      setRequests(data.requests);
      setLanguages(data.languages);
      setCounts(data.counts);
    } catch (e) {
      setError(e.message || "Failed to load song requests.");
    } finally {
      setLoading(false);
    }
  }, [adminFetch, status]);

  useEffect(() => {
    if (adminKey) {
      load();
    }
  }, [adminKey, load]);

  const approve = async (request, fields) => {
    const response = await adminFetch(`/admin/song-requests/${request.id}/approve`, {
      method: "POST",
      body: JSON.stringify(fields),
    });
    if (response.ok) {
      await load();
    }
    return response.ok;
  };

  const reject = async (request) => {
    const response = await adminFetch(`/admin/song-requests/${request.id}/reject`, { method: "POST" });
    if (response.ok) {
      await load();
    }
    return response.ok;
  };

  const heading = <h2 style={{
    fontSize: "2rem",
    fontWeight: "700",
    background: "linear-gradient(135deg, #06B6D4, #0EA5E9)",
    WebkitBackgroundClip: "text",
    WebkitTextFillColor: "transparent",
    marginBottom: "1rem",
  }}>Song Requests</h2>;

  if (!adminKey) {
    return <div style={{ maxWidth: "420px", margin: "0 auto", padding: "2rem 1rem" }}>
      {heading}
      {error && <p style={{ color: "#EF4444", marginBottom: ".75rem" }}>{error}</p>}
      <form
        style={{ display: "flex", gap: ".5rem" }}
        onSubmit={(e) => {
          e.preventDefault();
          const key = keyInput.trim();
          if (key) {
            storeKey(key);
            setAdminKey(key);
            setKeyInput("");
          }
        }}
      >
        <Input type="password" placeholder="Admin key" value={keyInput} onChange={(e) => setKeyInput(e.target.value)} />
        <Button type="submit" background="#06B6D4" color="white" _hover={{ background: "#0891B2" }} disabled={!keyInput.trim()}>
          Sign in
        </Button>
      </form>
    </div>;
  }

  return <div style={{ maxWidth: "900px", margin: "0 auto", padding: "1rem" }}>
    <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
      {heading}
      <Button size="sm" variant="ghost" onClick={signOut}>Sign out</Button>
    </div>
    <datalist id="karaoke-admin-languages">
      {languages.map((l) => <option key={l} value={l} />)}
    </datalist>
    <Tabs.Root value={status} onValueChange={(e) => {
      setRequests([]);
      setStatus(e.value);
    }} variant="enclosed">
      <Tabs.List>
        {STATUSES.map((s) => (
          <Tabs.Trigger key={s.value} value={s.value}>
            {s.label}{counts[s.value] ? ` (${counts[s.value]})` : ""}
          </Tabs.Trigger>
        ))}
      </Tabs.List>
    </Tabs.Root>
    {loading && requests.length === 0 && <p style={{ marginTop: "1rem" }}>Loading...</p>}
    {error && <p style={{ marginTop: "1rem", color: "#EF4444" }}>{error}</p>}
    {!loading && !error && requests.length === 0 && <p style={{ marginTop: "1rem" }}>Nothing here.</p>}
    {requests.map((request) => (
      <RequestCard
        key={`${request.id}-${request.status}-${request.reviewedAt}`}
        request={request}
        onApprove={approve}
        onReject={reject}
      />
    ))}
  </div>;
};

export default KaraokeAdmin;
