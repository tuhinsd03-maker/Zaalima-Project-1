output "application_url" {
  value       = "https://${var.app_domain}"
  description = "Configure DNS for this name to point to the ALB DNS name."
}

output "load_balancer_dns_name" {
  value = aws_lb.app.dns_name
}

output "backend_ecr_repository_url" {
  value = aws_ecr_repository.backend.repository_url
}

output "realtime_ecr_repository_url" {
  value = aws_ecr_repository.realtime.repository_url
}

output "ecs_cluster_name" {
  value = aws_ecs_cluster.this.name
}
