import { useEffect, useState } from 'react';
import { useNavigate, useParams, useLocation } from 'react-router';
import { useAuthUser } from '../../context/AuthUserContext';
import {
  canOverseeOfficeMaintenance,
  canUseOfficeMaintenance,
} from '../../utils/permissions';
import OfficeMaintenanceOverview from './OfficeMaintenanceOverview';
import OfficeMaintenancePerson from './OfficeMaintenancePerson';
import OfficeMaintenancePlace from './OfficeMaintenancePlace';

export default function OfficeMaintenancePage() {
  const navigate = useNavigate();
  const { userId, placeId } = useParams();
  const location = useLocation();
  const { user, role, permissions, loading } = useAuthUser();
  const [ready, setReady] = useState(false);

  const isAdminPath = location.pathname.startsWith('/admin/office-maintenance');
  const basePath = isAdminPath ? '/admin/office-maintenance' : '/office-maintenance';

  useEffect(() => {
    if (loading) return;
    if (!user) {
      navigate('/', { replace: true });
      return;
    }
    if (isAdminPath) {
      if (!canOverseeOfficeMaintenance(role)) {
        navigate('/dashboard', { replace: true });
        return;
      }
    } else if (!canUseOfficeMaintenance(role, permissions)) {
      navigate('/dashboard', { replace: true });
      return;
    }
    setReady(true);
  }, [loading, user, role, permissions, navigate, isAdminPath]);

  if (!ready) return null;

  if (placeId) {
    return <OfficeMaintenancePlace placeId={placeId} backTo={basePath} />;
  }

  if (userId) {
    return (
      <OfficeMaintenancePerson
        userId={userId}
        backTo={basePath}
        basePath={basePath}
      />
    );
  }

  return <OfficeMaintenanceOverview basePath={basePath} />;
}
