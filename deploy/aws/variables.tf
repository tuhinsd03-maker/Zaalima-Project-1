variable "aws_region" {
  description = "AWS region for the ECS deployment."
  type        = string
}

variable "environment" {
  description = "Environment name used in resource names and tags."
  type        = string
  default     = "staging"
}

variable "vpc_id" {
  description = "Existing VPC ID."
  type        = string
}

variable "public_subnet_ids" {
  description = "At least two public subnets in different Availability Zones for the ALB."
  type        = list(string)
  validation {
    condition     = length(var.public_subnet_ids) >= 2
    error_message = "Provide at least two public subnet IDs for the ALB."
  }
}

variable "private_subnet_ids" {
  description = "Private subnets with outbound access to ECR, CloudWatch, Secrets Manager, and MongoDB."
  type        = list(string)
  validation {
    condition     = length(var.private_subnet_ids) >= 2
    error_message = "Provide at least two private subnet IDs for ECS tasks."
  }
}

variable "app_domain" {
  description = "DNS name covered by the ACM certificate and used as the frontend origin."
  type        = string
}

variable "acm_certificate_arn" {
  description = "ACM certificate ARN in the same region as the ALB."
  type        = string
}

variable "mongodb_uri_secret_arn" {
  description = "Secrets Manager ARN containing the MongoDB connection URI as its SecretString."
  type        = string
}

variable "admin_secret_arn" {
  description = "Secrets Manager ARN containing the Zaalima admin secret as its SecretString."
  type        = string
}

variable "mongodb_db" {
  description = "MongoDB database name."
  type        = string
  default     = "zaalima"
}

variable "backend_image_tag" {
  description = "Immutable tag pushed to the backend ECR repository before apply."
  type        = string
}

variable "realtime_image_tag" {
  description = "Immutable tag pushed to the realtime ECR repository before apply."
  type        = string
}

variable "allowed_client_cidrs" {
  description = "Client CIDRs permitted to reach the public ALB over HTTPS. Restrict this for staging where possible."
  type        = list(string)
}

variable "api_desired_count" {
  type    = number
  default = 2
}

variable "realtime_desired_count" {
  type    = number
  default = 2
}

variable "worker_min_count" {
  type    = number
  default = 1
  validation {
    condition     = var.worker_min_count >= 1 && var.worker_min_count == floor(var.worker_min_count)
    error_message = "worker_min_count must be a positive whole number."
  }
}

variable "worker_max_count" {
  type    = number
  default = 10
  validation {
    condition     = var.worker_max_count >= var.worker_min_count && var.worker_max_count == floor(var.worker_max_count)
    error_message = "worker_max_count must be a whole number greater than or equal to worker_min_count."
  }
}

variable "log_retention_days" {
  type    = number
  default = 30
}
