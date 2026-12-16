using System;
using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace NyumbaPro.Api.Data.Migrations
{
    /// <inheritdoc />
    public partial class UnitLinksAndEscalationMarker : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.AddColumn<Guid>(
                name: "UnitId",
                table: "Payments",
                type: "uuid",
                nullable: true);

            migrationBuilder.AddColumn<Guid>(
                name: "UnitId",
                table: "MaintenanceRequests",
                type: "uuid",
                nullable: true);

            migrationBuilder.AddColumn<int>(
                name: "EscalationLevelNotified",
                table: "Invoices",
                type: "integer",
                nullable: false,
                defaultValue: 0);

            migrationBuilder.CreateIndex(
                name: "IX_Units_TenantId_PropertyId_UnitNumber",
                table: "Units",
                columns: new[] { "TenantId", "PropertyId", "UnitNumber" },
                unique: true);

            migrationBuilder.CreateIndex(
                name: "IX_Payments_UnitId",
                table: "Payments",
                column: "UnitId");

            migrationBuilder.CreateIndex(
                name: "IX_MaintenanceRequests_UnitId",
                table: "MaintenanceRequests",
                column: "UnitId");
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropIndex(
                name: "IX_Units_TenantId_PropertyId_UnitNumber",
                table: "Units");

            migrationBuilder.DropIndex(
                name: "IX_Payments_UnitId",
                table: "Payments");

            migrationBuilder.DropIndex(
                name: "IX_MaintenanceRequests_UnitId",
                table: "MaintenanceRequests");

            migrationBuilder.DropColumn(
                name: "UnitId",
                table: "Payments");

            migrationBuilder.DropColumn(
                name: "UnitId",
                table: "MaintenanceRequests");

            migrationBuilder.DropColumn(
                name: "EscalationLevelNotified",
                table: "Invoices");
        }
    }
}
