import { Navigate } from 'react-router';
import { isSignedIn } from '../utils/session';


function ProtectedRoute({ children }) {
  const token = isSignedIn();
  if (!token) return <Navigate to="/" replace />;
  return children;
}

export default ProtectedRoute;
