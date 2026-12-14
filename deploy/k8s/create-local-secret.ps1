$ErrorActionPreference = "Stop"

$mongoSecure = Read-Host "Paste the staging MONGODB_URI" -AsSecureString
$adminSecure = Read-Host "Paste the staging ADMIN_SECRET" -AsSecureString
$mongoPlain = [System.Net.NetworkCredential]::new("", $mongoSecure).Password
$adminPlain = [System.Net.NetworkCredential]::new("", $adminSecure).Password
if ([string]::IsNullOrWhiteSpace($mongoPlain) -or [string]::IsNullOrWhiteSpace($adminPlain)) {
    throw "Both staging secret values are required"
}

try {
    $manifest = [ordered]@{
        apiVersion = "v1"
        kind = "Secret"
        metadata = @{ name = "zaalima-secrets"; namespace = "zaalima" }
        type = "Opaque"
        data = @{
            MONGODB_URI = [Convert]::ToBase64String([Text.Encoding]::UTF8.GetBytes($mongoPlain))
            ADMIN_SECRET = [Convert]::ToBase64String([Text.Encoding]::UTF8.GetBytes($adminPlain))
        }
    } | ConvertTo-Json -Depth 5 -Compress

    $manifest | kubectl apply -f -
    if ($LASTEXITCODE -ne 0) { throw "kubectl could not create the local Kubernetes secret" }
} finally {
    Remove-Variable mongoSecure, adminSecure, mongoPlain, adminPlain, manifest -ErrorAction SilentlyContinue
}
