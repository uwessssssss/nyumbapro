# ---- Build stage ----
FROM mcr.microsoft.com/dotnet/sdk:8.0 AS build
WORKDIR /src
COPY NyumbaPro.sln ./
COPY src/NyumbaPro.Api/NyumbaPro.Api.csproj src/NyumbaPro.Api/
RUN dotnet restore
COPY . .
RUN dotnet publish src/NyumbaPro.Api/NyumbaPro.Api.csproj -c Release -o /app/publish /p:UseAppHost=false

# ---- Runtime stage ----
FROM mcr.microsoft.com/dotnet/aspnet:8.0 AS final
WORKDIR /app
COPY --from=build /app/publish .
ENV ASPNETCORE_URLS=http://+:8080
EXPOSE 8080
ENTRYPOINT ["dotnet", "NyumbaPro.Api.dll"]
