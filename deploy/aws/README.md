# AWS ECS deployment

This Terraform configuration implements the Project 1 AWS ECS worker-scaling path. It deploys the API and realtime service behind one HTTPS Application Load Balancer, runs the event consumer as a separate Fargate service, and scales that worker service from 1 to 10 tasks using average CPU. MongoDB remains external and must support change streams. No credentials or MongoDB values belong in Terraform variable files.

## Prerequisites

- An existing VPC with at least two public and two private subnets across Availability Zones.
- Private subnet routes to ECR, CloudWatch Logs, and Secrets Manager (NAT or VPC endpoints), plus network access to MongoDB.
- A DNS name and validated ACM certificate in the ALB's AWS region.
- Two Secrets Manager secrets whose SecretString values are the MongoDB URI and `ADMIN_SECRET`.
- AWS CLI and Terraform 1.6 or newer, configured for the intended account and region.

## Provision and publish images

Copy `terraform.tfvars.example` to `terraform.tfvars` and fill in the target environment values described below. Initialize Terraform and create only the empty ECR repositories first:

```powershell
terraform -chdir=deploy/aws init
terraform -chdir=deploy/aws validate
terraform -chdir=deploy/aws apply -target=aws_ecr_repository.backend -target=aws_ecr_repository.realtime
```

This targeted apply creates the image repositories only. Use a unique immutable tag, such as the commit SHA, then build and push both images from the repository root:

```powershell
$tag = git rev-parse --short=12 HEAD
$appDomain = "staging.example.com" # use the same name as app_domain in terraform.tfvars
$backendRepo = terraform -chdir=deploy/aws output -raw backend_ecr_repository_url
$realtimeRepo = terraform -chdir=deploy/aws output -raw realtime_ecr_repository_url
$registry = $backendRepo.Split('/')[0]
aws ecr get-login-password --region $env:AWS_REGION | docker login --username AWS --password-stdin $registry
docker build -f backend/Dockerfile --build-arg "VITE_WS_URL=wss://$appDomain" -t "${backendRepo}:$tag" .
docker build -f realtime-prototype/Dockerfile -t "${realtimeRepo}:$tag" .
docker push "${backendRepo}:$tag"
docker push "${realtimeRepo}:$tag"
```

Set `backend_image_tag` and `realtime_image_tag` in the local, ignored `terraform.tfvars` file to that tag before applying the full stack. Do not use the example tfvars with placeholder IDs.

## Provision

After image push, run a full plan and apply:

```powershell
terraform -chdir=deploy/aws plan -out=zaalima.tfplan
terraform -chdir=deploy/aws apply zaalima.tfplan
```

Review the plan for the selected AWS account, VPC, CIDRs, image tags, and expected Fargate/ALB/logging resources before applying. Terraform state contains infrastructure metadata and must be stored in an access-controlled remote backend for shared or production use. The example deliberately does not configure that backend because its location and encryption policy are environment-specific.

Point the application DNS name at the `load_balancer_dns_name` output using an alias/CNAME supported by the DNS provider. Configure `VITE_API_URL` and `VITE_WS_URL` as `https://<app_domain>` when building a separate frontend; this backend image serves the built React app from the same hostname. The ALB sends `/ws` traffic to the realtime service and other paths to the API.

The task security group admits application ports only from the ALB. The task execution role reads only the two supplied Secrets Manager ARNs. Set `allowed_client_cidrs` to a restricted range for staging when possible. Logs expire after the configured retention period. Review MongoDB allowlists, backups, TLS, and capacity independently before production use.

## Operations

Use ECS service events and CloudWatch logs for API, worker, and realtime task diagnosis. Worker scaling follows CPU with a 65% target, 30-second scale-out cooldown, and 300-second scale-in cooldown. This follows the project brief's worker-group scaling requirement; it does not claim that CPU is a direct queue-depth measure. Load-test only a disposable tenant and workflow, and observe MongoDB capacity as well as ECS task counts.

For teardown, inspect the selected environment and Terraform plan before `terraform destroy`; this removes the ALB, ECS services, repositories, and logs created by this configuration. It does not remove the externally managed VPC, certificate, secrets, DNS records, or MongoDB resources.
