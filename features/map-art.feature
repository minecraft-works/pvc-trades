Feature: Map art pictures in the trade details
  As a player buying map art
  I want to see what a map looks like
  So that I can pick map art by its looks, not only its name

  Pictures come from players with the PVC Trades game mod, who saw the maps
  in the game (ADR-049); the history Worker serves them.

  Background:
    Given a map art shop sells "Sunset", "Unsent" and the bundle "Garden"

  @map-art
  Scenario: Trade details show a map's picture sent from the game
    Given a player sent the picture of "Sunset" from the game
    And the app is open
    When I open the details of "Sunset"
    Then the details show 1 map art picture
    And the picture is drawn in the game's colours

  @map-art
  Scenario: A bundle shows its maps in its order, an empty square for a map nobody sent
    Given a player sent the first and last of the 3 maps of the bundle "Garden"
    And the app is open
    When I open the details of "Garden"
    Then the details show 2 map art pictures and 1 empty square

  @map-art
  Scenario: Map art nobody sent has no details to open
    Given a player sent the picture of "Sunset" from the game
    And the app is open
    Then the row of "Unsent" has no details button

  @map-art
  Scenario: The Map Art gallery lists every picture, sold in a shop or not
    Given players sent "Sunset" from a shop and "Chess" on its own
    And the app is open
    When I open the Map Art gallery
    Then the gallery lists "Chess" then "Sunset"
    And "Chess" says where it was seen
    And "Sunset" shows the trade that sells it
    And the gallery draws its pictures
    When I show only the map art for sale
    Then the gallery lists only "Sunset"

  @map-art
  Scenario: Maps seen side by side on a wall show as one larger picture
    Given players saw "Sunset" twice side by side on a wall, the right one upside down, and "Chess" on its own
    And the app is open
    When I open the Map Art gallery
    Then the gallery lists "Wall" then "Chess"
    And the gallery shows the wall as one picture of 2 × 1 maps
    And the right map is drawn upside down
