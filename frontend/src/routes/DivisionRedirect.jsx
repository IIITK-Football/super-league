import { Navigate, useParams } from 'react-router-dom';

// There is one home page. A division's address (/wsl, /wsl/2027) leads to it with that division and season chosen.
export function DivisionRedirect() {
  const { division, season } = useParams();
  const query = new URLSearchParams({ division, ...(season ? { season } : {}) });
  return <Navigate to={`/?${query}`} replace />;
}
