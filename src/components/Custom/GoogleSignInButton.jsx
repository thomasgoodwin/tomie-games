import { useState } from "react";
import { GoogleLogin } from "@react-oauth/google";
import { useAuth } from "./authContext";

const GoogleSignInButton = ({ size = "medium", onSignedIn }) => {
  const { signIn } = useAuth();
  const [error, setError] = useState(null);

  if (!import.meta.env.VITE_GOOGLE_CLIENT_ID) {
    return <span style={{ fontSize: ".85rem", opacity: 0.7 }}>Sign-in isn't configured (VITE_GOOGLE_CLIENT_ID).</span>;
  }

  return (
    <div style={{ display: "flex", flexDirection: "column", alignItems: "center", gap: ".35rem" }}>
      <GoogleLogin
        size={size}
        shape="pill"
        theme="filled_black"
        onSuccess={async (response) => {
          setError(null);
          try {
            const data = await signIn(response.credential);
            onSignedIn?.(data);
          } catch {
            setError("Sign-in failed, please try again.");
          }
        }}
        onError={() => setError("Sign-in failed, please try again.")}
      />
      {error && <span style={{ color: "#EF4444", fontSize: ".8rem" }}>{error}</span>}
    </div>
  );
};

export default GoogleSignInButton;
