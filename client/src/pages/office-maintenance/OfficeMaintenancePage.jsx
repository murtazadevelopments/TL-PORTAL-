import { useEffect, useState } from 'react';
import { useNavigate, useParams, useLocation } from 'react-router';
import { useAuthUser } from '../../context/AuthUserContext';
import {
  canOverseeOfficeMaintenance,
  canUseOfficeMaintenance,
} from '../../utils/permissions';
import api from '../../api/client';
import OfficeMaintenanceOverview from './OfficeMaintenanceOverview';
import OfficeMaintenancePerson from './OfficeMaintenancePerson';
import OfficeMaintenancePlace from './OfficeMaintenancePlace';
import {
  forceOmSecurityLogout,
  looksLikeOmRef,
  looksLikeRawOmId,
} from './omSecurity';

export default function OfficeMaintenancePage() {
  const navigate = useNavigate();
  const { personRef, placeRef, legacyId } = useParams();
  const location = useLocation();
  const { user, role, permissions, loading, logout } = useAuthUser();
  const [ready, setReady] = useState(false);
  const [resolvedUserId, setResolvedUserId] = useState(null);
  const [resolvedPlaceId, setResolvedPlaceId] = useState(null);
  const [resolving, setResolving] = useState(false);

  const isAdminPath = location.pathname.startsWith('/admin/office-maintenance');
  const basePath = isAdminPath ? '/admin/office-maintenance' : '/office-maintenance';
  const canOversee = canOverseeOfficeMaintenance(role);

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
    } else if (canOverseeOfficeMaintenance(role)) {
      navigate('/admin/office-maintenance', { replace: true });
      return;
    } else if (!canUseOfficeMaintenance(role, permissions)) {
      navigate('/dashboard', { replace: true });
      return;
    }

    // Any bare numeric leftover URL → immediate logout (ID enumeration / tamper).
    if (looksLikeRawOmId(legacyId) || looksLikeRawOmId(personRef) || looksLikeRawOmId(placeRef)) {
      forceOmSecurityLogout({ logout, navigate });
      return;
    }

    setReady(true);
  }, [
    loading,
    user,
    role,
    permissions,
    navigate,
    isAdminPath,
    legacyId,
    personRef,
    placeRef,
    logout,
  ]);

  useEffect(() => {
    if (!ready || !user) return;
    let cancelled = false;

    async function resolveRefs() {
      // Assignee workspace has no person segment — always self.
      if (!isAdminPath && !personRef && !placeRef && !legacyId) {
        setResolvedUserId(Number(user.id));
        setResolvedPlaceId(null);
        return;
      }

      if (placeRef) {
        if (!looksLikeOmRef(placeRef)) {
          forceOmSecurityLogout({ logout, navigate });
          return;
        }
        setResolving(true);
        try {
          const { data } = await api.get(
            `/api/office-maintenance/resolve/place/${encodeURIComponent(placeRef)}`
          );
          if (cancelled) return;
          const placeId = Number(data.place_id);
          const ownerId = Number(data.owner_user_id);
          if (!placeId) {
            forceOmSecurityLogout({ logout, navigate });
            return;
          }
          if (!canOversee && Number(user.id) !== ownerId) {
            forceOmSecurityLogout({ logout, navigate });
            return;
          }
          setResolvedPlaceId(placeId);
          setResolvedUserId(ownerId || null);
        } catch {
          if (!cancelled) forceOmSecurityLogout({ logout, navigate });
        } finally {
          if (!cancelled) setResolving(false);
        }
        return;
      }

      if (personRef) {
        if (!looksLikeOmRef(personRef)) {
          forceOmSecurityLogout({ logout, navigate });
          return;
        }
        setResolving(true);
        try {
          const { data } = await api.get(
            `/api/office-maintenance/resolve/person/${encodeURIComponent(personRef)}`
          );
          if (cancelled) return;
          const userId = Number(data.user_id);
          if (!userId) {
            forceOmSecurityLogout({ logout, navigate });
            return;
          }
          if (!canOversee && Number(user.id) !== userId) {
            forceOmSecurityLogout({ logout, navigate });
            return;
          }
          setResolvedUserId(userId);
          setResolvedPlaceId(null);
        } catch {
          if (!cancelled) forceOmSecurityLogout({ logout, navigate });
        } finally {
          if (!cancelled) setResolving(false);
        }
        return;
      }

      // Unknown leftover path segment (not person/item) → logout.
      if (legacyId) {
        forceOmSecurityLogout({ logout, navigate });
      }
    }

    resolveRefs();
    return () => {
      cancelled = true;
    };
  }, [
    ready,
    user,
    isAdminPath,
    personRef,
    placeRef,
    legacyId,
    canOversee,
    logout,
    navigate,
  ]);

  if (!ready || resolving) return null;

  // Non-admin assignee home = own dashboard (no id in URL).
  if (!isAdminPath && !personRef && !placeRef && resolvedUserId) {
    return (
      <OfficeMaintenancePerson
        userId={resolvedUserId}
        backTo={basePath}
        basePath={basePath}
        hideBack
      />
    );
  }

  if (resolvedPlaceId) {
    return (
      <OfficeMaintenancePlace
        placeId={resolvedPlaceId}
        backTo={basePath}
        personBack={
          canOversee && resolvedUserId
            ? null
            : basePath
        }
        personRef={null}
      />
    );
  }

  if (isAdminPath && personRef && resolvedUserId) {
    return (
      <OfficeMaintenancePerson
        userId={resolvedUserId}
        backTo={basePath}
        basePath={basePath}
      />
    );
  }

  if (isAdminPath) {
    return <OfficeMaintenanceOverview basePath={basePath} />;
  }

  return null;
}
