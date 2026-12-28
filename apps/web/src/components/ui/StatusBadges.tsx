import { Badge } from './primitives';

function Dot({ color }: { color: string }) {
  return <span className="inline-block h-1.5 w-1.5 rounded-full shrink-0" style={{ backgroundColor: color }} />;
}

export function HealthBadge({ status, label }: { status: string; label?: string }) {
  switch (status) {
    case 'OPERATIONAL':
      return (
        <Badge variant="ok">
          <Dot color="#3FB979" /> {label ?? 'Operational'}
        </Badge>
      );
    case 'DEGRADED':
      return (
        <Badge variant="warn">
          <Dot color="#D29922" /> {label ?? 'Degraded'}
        </Badge>
      );
    case 'DOWN':
      return (
        <Badge variant="crit">
          <Dot color="#E5534B" /> {label ?? 'Down'}
        </Badge>
      );
    case 'MAINTENANCE':
      return (
        <Badge variant="accent">
          <Dot color="#4C82FB" /> {label ?? 'Maintenance'}
        </Badge>
      );
    default:
      return (
        <Badge variant="slate">
          <Dot color="#8B949E" /> {label ?? 'Unknown'}
        </Badge>
      );
  }
}

export function VerificationBadge({ status }: { status: string }) {
  switch (status) {
    case 'VERIFIED':
      return <Badge variant="ok">Verified</Badge>;
    case 'PENDING':
      return <Badge variant="warn">Pending</Badge>;
    case 'FAILED':
      return <Badge variant="crit">Failed</Badge>;
    case 'EXPIRED':
      return <Badge variant="warn">Expired</Badge>;
    case 'REVOKED':
      return <Badge variant="crit">Revoked</Badge>;
    default:
      return <Badge variant="slate">{status}</Badge>;
  }
}

export function SeverityBadge({ severity }: { severity: string }) {
  switch (severity) {
    case 'CRITICAL':
      return <Badge variant="crit">Critical</Badge>;
    case 'HIGH':
      return <Badge variant="crit">High</Badge>;
    case 'MEDIUM':
      return <Badge variant="warn">Medium</Badge>;
    case 'LOW':
      return <Badge variant="slate">Low</Badge>;
    default:
      return <Badge variant="slate">Info</Badge>;
  }
}

export function StatusBadge({ status }: { status: string }) {
  switch (status) {
    case 'OPEN':
    case 'NEW':
      return <Badge variant="warn">{status.replace(/_/g, ' ')}</Badge>;
    case 'ACKNOWLEDGED':
      return <Badge variant="warn">{status.replace(/_/g, ' ')}</Badge>;
    case 'INVESTIGATING':
      return <Badge variant="accent">{status.replace(/_/g, ' ')}</Badge>;
    case 'RESOLVED':
    case 'VERIFIED':
    case 'ANCHORED':
    case 'READY':
    case 'COMPLETED':
      return <Badge variant="ok">{status.replace(/_/g, ' ')}</Badge>;
    case 'FALSE_POSITIVE':
    case 'DISABLED':
    case 'SKIPPED_MAINTENANCE':
      return <Badge variant="slate">{status.replace(/_/g, ' ')}</Badge>;
    case 'FAILED':
    case 'HASH_MISMATCH':
      return <Badge variant="crit">{status.replace(/_/g, ' ')}</Badge>;
    case 'PENDING':
    case 'PENDING_ANCHORING':
    case 'GENERATING':
      return <Badge variant="warn">{status.replace(/_/g, ' ')}</Badge>;
    default:
      return <Badge variant="slate">{status.replace(/_/g, ' ')}</Badge>;
  }
}
