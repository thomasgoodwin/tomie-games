import { Outlet } from "react-router-dom";
import AuthProvider from "@/components/Custom/AuthProvider";
import AccountMenu from "@/components/Custom/AccountMenu";

const KaraokeLayout = () => (
  <AuthProvider>
    <div style={{ display: "flex", justifyContent: "flex-end", alignItems: "center", minHeight: "48px", padding: ".5rem 1rem" }}>
      <AccountMenu />
    </div>
    <Outlet />
  </AuthProvider>
);

export default KaraokeLayout;
